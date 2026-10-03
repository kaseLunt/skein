use skein_cli::jammer_probe::probe_jammers;
use skein_cli::{
    Arm, CliError, CustodyCheck, bench_links, bench_los, bench_steps, check_contact, check_custody,
    check_interference, custody_series, custody_svg, digest_stream, handoff, load_bundle,
    read_inputs, ridge_world, run, write_test_world, write_web_fixtures,
};
use skein_engine::ScenarioBundle;
use skein_engine::handoff::not_a_ridge_world;
use std::collections::BTreeMap;
use std::path::Path;
use std::process::ExitCode;
use std::sync::Arc;

const USAGE: &str = "usage: skein <command> [--flag value …]

commands:
  run           --scenario FILE --seed N [--ticks N] [--inputs FILE] [--out FILE] [ARM]
  digest        --scenario FILE --seed N --ticks N [--inputs FILE] --out FILE [ARM]
  bench         --scenario FILE [--seed N] [--warm-up N] [--ticks N] [--drones N]
  bench-los     --scenario FILE [--seed N] [--drones N] [--range M] [--rounds N]
  bench-links   --scenario FILE [--seed N] [--at-tick N] [--rounds N]
  probe-jammers --scenario FILE [--powers 1,10] [--out FILE]
  handoff       (--scenario FILE | --ridge-height M) [--seeds N] [--first N] [--min F]
  check-custody --scenario FILE --seeds N --min F [ARM]
  check-contact --scenario FILE --seeds N
  check-interference --scenario FILE [--seeds N] [ARM]
  custody-series --scenario FILE --seed N --out FILE [--svg FILE]
  gen-test-tile --out DIR
  web-fixtures  --out DIR
  help

ARM, a paired arm of the scenario: [--channel ideal|radio] [--mast off] [--cuts off] [--jammers off]";

/// The flags that pick a paired arm (`ARM` in `USAGE`).
const ARM_FLAGS: [&str; 4] = ["channel", "mast", "cuts", "jammers"];

struct Flags(BTreeMap<String, String>);

impl Flags {
    fn parse(args: &[String]) -> Result<Self, CliError> {
        let mut map = BTreeMap::new();
        let mut it = args.iter();
        while let Some(key) = it.next() {
            let name = key
                .strip_prefix("--")
                .ok_or_else(|| CliError(format!("unexpected argument {key}\n\n{USAGE}")))?;
            let value = it
                .next()
                .ok_or_else(|| CliError(format!("--{name} needs a value")))?;
            map.insert(name.to_owned(), value.clone());
        }
        Ok(Self(map))
    }
    /// Reject any flag `command` does not accept, so a typo cannot silently fall back to a default.
    fn accept(&self, command: &str, accepted: &[&str]) -> Result<(), CliError> {
        match self.0.keys().find(|k| !accepted.contains(&k.as_str())) {
            Some(k) => Err(CliError(format!(
                "unknown flag --{k} for {command}

{USAGE}"
            ))),
            None => Ok(()),
        }
    }
    fn get(&self, key: &str) -> Option<&str> {
        self.0.get(key).map(String::as_str)
    }
    fn required(&self, key: &str) -> Result<&str, CliError> {
        self.get(key)
            .ok_or_else(|| CliError(format!("missing --{key}\n\n{USAGE}")))
    }
    fn number<T: std::str::FromStr>(&self, key: &str, default: T) -> Result<T, CliError> {
        match self.get(key) {
            None => Ok(default),
            Some(v) => v
                .parse()
                .map_err(|_| CliError(format!("--{key}: not a number: {v}"))),
        }
    }
}

fn emit(json: String, out: Option<&str>) -> Result<(), CliError> {
    match out {
        Some(path) => std::fs::write(path, json).map_err(|e| CliError(format!("{path}: {e}"))),
        None => {
            println!("{json}");
            Ok(())
        }
    }
}

fn to_json<T: serde::Serialize>(value: &T) -> String {
    serde_json::to_string_pretty(value).expect("CLI output serializes")
}

/// The paired arm the flags pick (M2 spec §13); the default is the scenario as written.
fn arm(flags: &Flags) -> Result<Arm, CliError> {
    let off = |key: &str| match flags.get(key) {
        None => Ok(false),
        Some("off") => Ok(true),
        Some(v) => Err(CliError(format!("--{key} takes off, found {v}"))),
    };
    let (ideal, channel_radio) = match flags.get("channel") {
        None => (false, false),
        Some("ideal") => (true, false),
        Some("radio") => (false, true),
        Some(v) => {
            return Err(CliError(format!(
                "--channel takes ideal or radio, found {v}"
            )));
        }
    };
    Ok(Arm {
        ideal,
        channel_radio,
        mast_off: off("mast")?,
        cuts_off: off("cuts")?,
        jammers_off: off("jammers")?,
    })
}

/// The scenario `--scenario` names, as the arm the flags pick.
fn arm_bundle(flags: &Flags, arm: &Arm) -> Result<Arc<ScenarioBundle>, CliError> {
    Ok(Arc::new(arm.apply(&load_bundle(Path::new(
        flags.required("scenario")?,
    ))?)?))
}

/// `check-custody`'s result, named by its arm.
fn custody(flags: &Flags) -> Result<CustodyCheck, CliError> {
    flags.accept(
        "check-custody",
        &[&["scenario", "seeds", "min"][..], &ARM_FLAGS].concat(),
    )?;
    let arm = arm(flags)?;
    let bundle = arm_bundle(flags, &arm)?;
    let min: f64 = flags
        .required("min")?
        .parse()
        .map_err(|_| CliError("--min: not a number".into()))?;
    let seeds: u64 = flags
        .required("seeds")?
        .parse()
        .map_err(|_| CliError("--seeds: not a number".into()))?;
    let mut c = check_custody(&bundle, seeds, min);
    c.arm = arm.name();
    Ok(c)
}

fn cli(args: &[String]) -> Result<(), CliError> {
    let (command, rest) = args
        .split_first()
        .ok_or_else(|| CliError(USAGE.to_owned()))?;
    let flags = Flags::parse(rest)?;
    match command.as_str() {
        "run" | "digest" => {
            flags.accept(
                command,
                &[
                    &["scenario", "seed", "ticks", "inputs", "out"][..],
                    &ARM_FLAGS,
                ]
                .concat(),
            )?;
            let arm = arm(&flags)?;
            let bundle = arm_bundle(&flags, &arm)?;
            let seed = flags.number("seed", 1u64)?;
            let ticks = flags.number("ticks", bundle.duration_ticks())?;
            let inputs = read_inputs(flags.get("inputs").map(Path::new), &bundle)?;
            if command == "run" {
                let mut summary = run(bundle, seed, ticks, &inputs)?;
                summary.arm = arm.name();
                emit(to_json(&summary), flags.get("out"))
            } else {
                let stream = digest_stream(bundle, seed, ticks, &inputs)?;
                emit(
                    serde_json::to_string(&stream).expect("digests serialize"),
                    Some(flags.required("out")?),
                )
            }
        }
        "bench" => {
            flags.accept(command, &["scenario", "seed", "warm-up", "ticks", "drones"])?;
            let bundle = load_bundle(Path::new(flags.required("scenario")?))?;
            let drones = flags
                .get("drones")
                .map(|_| flags.number("drones", 0u32))
                .transpose()?;
            let result = bench_steps(
                &bundle,
                drones,
                flags.number("seed", 1u64)?,
                flags.number("warm-up", 0u64)?,
                flags.number("ticks", 1000u64)?,
            );
            emit(to_json(&result), None)
        }
        "bench-los" => {
            flags.accept(command, &["scenario", "seed", "drones", "range", "rounds"])?;
            let bundle = load_bundle(Path::new(flags.required("scenario")?))?;
            let result = bench_los(
                &bundle,
                flags.number("drones", 50u32)?,
                flags.number("range", 5000.0f64)?,
                flags.number("rounds", 5u32)?,
                flags.number("seed", 1u64)?,
            );
            emit(to_json(&result), None)
        }
        "bench-links" => {
            flags.accept(command, &["scenario", "seed", "at-tick", "rounds"])?;
            let bundle = Arc::new(load_bundle(Path::new(flags.required("scenario")?))?);
            emit(
                to_json(&bench_links(
                    &bundle,
                    flags.number("seed", 1u64)?,
                    flags.number("at-tick", 3000u64)?,
                    flags.number("rounds", 5u32)?,
                )),
                None,
            )
        }
        "probe-jammers" => {
            flags.accept(command, &["scenario", "powers", "out"])?;
            let powers: Vec<f64> = flags
                .get("powers")
                .unwrap_or("1,10")
                .split(',')
                .map(|value| {
                    value
                        .parse()
                        .map_err(|_| CliError(format!("--powers: not a number: {value}")))
                })
                .collect::<Result<_, _>>()?;
            let bundle = load_bundle(Path::new(flags.required("scenario")?))?;
            emit(to_json(&probe_jammers(&bundle, &powers)?), flags.get("out"))
        }
        "handoff" => {
            flags.accept(
                command,
                &["scenario", "ridge-height", "seeds", "first", "min"],
            )?;
            // The committed scenario is the gate; a generated taller ridge is the diagnostic.
            let bundle = Arc::new(match (flags.get("scenario"), flags.get("ridge-height")) {
                (Some(path), None) => {
                    let b = load_bundle(Path::new(path))?;
                    if let Some(why) = not_a_ridge_world(&b) {
                        return Err(CliError(format!("{path}: {why}")));
                    }
                    b
                }
                (None, Some(_)) => ridge_world(flags.number("ridge-height", 0.0f64)?)?,
                _ => {
                    return Err(CliError(format!(
                        "handoff needs exactly one of --scenario and --ridge-height\n\n{USAGE}"
                    )));
                }
            });
            let min = flags.number("min", 0.95f64)?;
            let s = handoff(
                &bundle,
                flags.number("first", 1u64)?,
                flags.number("seeds", 100u64)?,
            );
            emit(to_json(&s), None)?;
            if s.success_fraction < min {
                return Err(CliError(format!(
                    "ridge handoff succeeded in {} of {} seeds ({}), below {min}",
                    s.successes, s.seeds, s.success_fraction
                )));
            }
            Ok(())
        }
        "check-custody" => {
            let c = custody(&flags)?;
            emit(to_json(&c), None)?;
            if !c.passed {
                return Err(CliError(format!(
                    "mean custody fraction {} over {} seeds is below the threshold {}",
                    c.mean,
                    c.seeds.len(),
                    c.threshold
                )));
            }
            Ok(())
        }
        "check-contact" => {
            flags.accept(command, &["scenario", "seeds"])?;
            let bundle = Arc::new(load_bundle(Path::new(flags.required("scenario")?))?);
            let c = check_contact(&bundle, flags.number("seeds", 20u64)?)?;
            emit(to_json(&c), None)?;
            if !c.passed {
                return Err(CliError(format!(
                    "a cut drone did not fall silent within {} s or stay silent through its cut, or a drone stayed silent longer than {} s with no cut to explain it",
                    c.contact_s, c.bound_s
                )));
            }
            Ok(())
        }
        "check-interference" => {
            flags.accept(command, &[&["scenario", "seeds"][..], &ARM_FLAGS].concat())?;
            let arm = arm(&flags)?;
            let bundle = arm_bundle(&flags, &arm)?;
            let mut check = check_interference(&bundle, flags.number("seeds", 20u64)?)?;
            check.arm = arm.name();
            emit(to_json(&check), None)?;
            if !check.passed {
                return Err(CliError("interference gate failed: an unexplained or quiet-region raise, more than one noise-explained raise in the arm, or no region within 60 s of activation".into()));
            }
            Ok(())
        }
        "custody-series" => {
            flags.accept(command, &["scenario", "seed", "out", "svg"])?;
            let (out, seed) = (flags.required("out")?, flags.number("seed", 1u64)?);
            let bundle = Arc::new(load_bundle(Path::new(flags.required("scenario")?))?);
            let series = custody_series(&bundle, seed)?;
            emit(to_json(&series), Some(out))?;
            match flags.get("svg") {
                Some(path) => std::fs::write(path, custody_svg(&series))
                    .map_err(|e| CliError(format!("{path}: {e}"))),
                None => Ok(()),
            }
        }
        "gen-test-tile" => {
            flags.accept(command, &["out"])?;
            for path in write_test_world(Path::new(flags.required("out")?))? {
                println!("wrote {}", path.display());
            }
            Ok(())
        }
        "web-fixtures" => {
            flags.accept(command, &["out"])?;
            for path in write_web_fixtures(Path::new(flags.required("out")?))? {
                println!("wrote {}", path.display());
            }
            Ok(())
        }
        "help" | "--help" | "-h" => {
            flags.accept(command, &[])?;
            println!("{USAGE}");
            Ok(())
        }
        other => Err(CliError(format!("unknown command {other}\n\n{USAGE}"))),
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match cli(&args) {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("error: {e}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| (*s).to_owned()).collect()
    }

    /// The test world, written fresh into a directory of this test process's own under the system's
    /// temporary directory and removed when dropped: two concurrent test runs cannot share it.
    struct World(std::path::PathBuf);

    impl World {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            write_test_world(&dir).unwrap();
            Self(dir)
        }
    }

    impl std::ops::Deref for World {
        type Target = Path;
        fn deref(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for World {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn jammer_probe_writes_its_report_and_rejects_invalid_power_arguments() {
        let dir = World::new("skein-cli-jammer-probe");
        let path = dir.join("crossing.json");
        let mut scenario: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        scenario["channel"] = "radio".into();
        scenario["jammers"] = serde_json::json!([{
            "site": {"e": 1000.0, "n": 1000.0}, "on": []
        }]);
        std::fs::write(&path, serde_json::to_string(&scenario).unwrap()).unwrap();
        let out = dir.join("probe.json");
        cli(&args(&[
            "probe-jammers",
            "--scenario",
            path.to_str().unwrap(),
            "--powers",
            "1,10",
            "--out",
            out.to_str().unwrap(),
        ]))
        .unwrap();
        let report: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&out).unwrap()).unwrap();
        assert_eq!(report["cases"].as_array().unwrap().len(), 8);
        assert_eq!(report["cases"][4]["receiver_agl_m"], 400.0);
        let err = cli(&args(&[
            "probe-jammers",
            "--scenario",
            path.to_str().unwrap(),
            "--powers",
            "one,10",
        ]))
        .unwrap_err();
        assert!(err.0.starts_with("--powers: not a number"));
    }

    #[test]
    fn handoff_refuses_a_bundle_that_is_not_the_ridge_world() {
        let dir = World::new("skein-cli-not-ridge");
        // The ridge world without its vehicle: the check would read vehicle 0.
        let path = dir.join("ridge-handoff.json");
        let mut json: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        json["vehicles"]["count"] = 0.into();
        std::fs::write(&path, json.to_string()).unwrap();
        let err = cli(&args(&["handoff", "--scenario", path.to_str().unwrap()])).unwrap_err();
        assert!(err.0.contains("it has 0 vehicles, not 1"), "{err}");
        // Another world entirely.
        let crossing = dir.join("crossing.json");
        let err = cli(&args(&[
            "handoff",
            "--scenario",
            crossing.to_str().unwrap(),
        ]))
        .unwrap_err();
        assert!(err.0.contains("not the Ridge Handoff world"), "{err}");
    }

    #[test]
    fn the_arm_flags_pick_an_arm_and_refuse_anything_else() {
        let pick = |list: &[&str]| arm(&Flags::parse(&args(list)).unwrap());
        assert_eq!(pick(&[]).unwrap(), Arm::default());
        assert_eq!(
            pick(&["--channel", "ideal", "--mast", "off", "--cuts", "off"]).unwrap(),
            Arm {
                ideal: true,
                channel_radio: false,
                mast_off: true,
                cuts_off: true,
                jammers_off: false,
            }
        );
        assert_eq!(
            pick(&["--channel", "radio"]).unwrap(),
            Arm {
                channel_radio: true,
                ..Arm::default()
            }
        );
        let err = |list: &[&str]| pick(list).unwrap_err().0;
        assert_eq!(
            err(&["--channel", "radioo"]),
            "--channel takes ideal or radio, found radioo"
        );
        assert_eq!(err(&["--mast", "on"]), "--mast takes off, found on");
        assert_eq!(err(&["--cuts", "up"]), "--cuts takes off, found up");
        assert_eq!(err(&["--jammers", "on"]), "--jammers takes off, found on");
        assert!(pick(&["--jammers", "off"]).unwrap().jammers_off);
        // Only run, digest, check-custody and check-interference take an arm.
        let err = cli(&args(&["bench", "--scenario", "x.json", "--mast", "off"])).unwrap_err();
        assert!(err.0.starts_with("unknown flag --mast for bench"), "{err}");
    }

    #[test]
    fn run_digest_and_check_custody_run_the_arm_and_name_it() {
        let dir = World::new("skein-cli-arms");
        // Crossing, 5 s long, on the radio with a mast and a cut.
        let scenario = dir.join("crossing.json");
        let mut json: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&scenario).unwrap()).unwrap();
        json["duration_s"] = 5.0.into();
        json["channel"] = "radio".into();
        json["mast"] = serde_json::json!({ "height_m": 90.0, "up_at_s": 0.0 });
        json["link_cuts"] = serde_json::json!([{ "nodes": [5], "from_s": 1.0, "to_s": 2.0 }]);
        std::fs::write(&scenario, json.to_string()).unwrap();
        let path = scenario.to_str().unwrap();
        let out = dir.join("out.json");
        let output = |command: &str, arm: &[&str]| {
            let base = [command, "--scenario", path, "--out", out.to_str().unwrap()];
            cli(&args(&[&base[..], arm].concat())).unwrap();
            serde_json::from_str::<serde_json::Value>(&std::fs::read_to_string(&out).unwrap())
                .unwrap()
        };
        let written = output("run", &[]);
        assert!(written.get("arm").is_none(), "{written}");
        assert!(written["channel"]["unreachable"].is_u64());
        let ideal = output("run", &["--channel", "ideal"]);
        assert_eq!(ideal["arm"], "ideal");
        assert!(ideal.get("channel").is_none(), "the ideal arm has no radio");
        for (arm, name) in [
            (&["--mast", "off"][..], "mast off"),
            (&["--cuts", "off"], "cuts off"),
            (&["--mast", "off", "--cuts", "off"], "mast off, cuts off"),
        ] {
            let s = output("run", arm);
            assert_eq!(s["arm"], name);
            assert_ne!(s["final_digest"], written["final_digest"], "{name}");
        }
        // The digest stream runs the arm too.
        let digests = |arm: &[&str]| output("digest", arm)["digests"].clone();
        assert_eq!(digests(&[]).as_array().unwrap().len(), 50);
        assert_ne!(digests(&["--channel", "ideal"]), digests(&[]));
        // check-custody: the scenario as written names no arm, and so prints as before.
        let custody = |arm: &[&str]| {
            let base = ["--scenario", path, "--seeds", "1", "--min", "0"];
            custody(&Flags::parse(&args(&[&base[..], arm].concat())).unwrap())
        };
        let written = custody(&[]).unwrap();
        assert_eq!(written.arm, None);
        assert!(serde_json::to_value(&written).unwrap().get("arm").is_none());
        let c = custody(&["--channel", "ideal", "--cuts", "off"]).unwrap();
        assert_eq!(c.arm.as_deref(), Some("ideal, cuts off"));
        assert!(
            custody(&["--channel", "nope"])
                .unwrap_err()
                .0
                .contains("--channel takes ideal or radio")
        );
    }

    #[test]
    fn check_contact_fails_the_command_when_the_gate_fails() {
        let dir = World::new("skein-cli-contact");
        // Crossing, 60 s long, on the radio, with drones 5 and 6 cut over [20, 50) s.
        let scenario = dir.join("crossing.json");
        let mut json: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&scenario).unwrap()).unwrap();
        json["duration_s"] = 60.0.into();
        json["channel"] = "radio".into();
        json["link_cuts"] = serde_json::json!([{ "nodes": [5, 6], "from_s": 20.0, "to_s": 50.0 }]);
        std::fs::write(&scenario, json.to_string()).unwrap();
        let path = scenario.to_str().unwrap();
        let check = || {
            cli(&args(&[
                "check-contact",
                "--scenario",
                path,
                "--seeds",
                "1",
            ]))
        };
        assert!(check().is_ok());
        // A station that hears no drone fails the gate, and the command with it.
        json["radio"] = serde_json::json!({ "station_gain_dbi": -100.0 });
        std::fs::write(&scenario, json.to_string()).unwrap();
        let err = check().unwrap_err();
        assert!(
            err.0
                .contains("a drone stayed silent longer than 5 s with no cut to explain it"),
            "{err}"
        );
        let err = cli(&args(&["check-contact", "--scenario", path, "--min", "1"])).unwrap_err();
        assert!(
            err.0.starts_with("unknown flag --min for check-contact"),
            "{err}"
        );
    }

    #[test]
    fn custody_series_writes_the_series_and_its_chart() {
        let dir = World::new("skein-cli-series");
        // Crossing, 30 s long, on the radio, with drone 5 cut over [10, 20) s.
        let scenario = dir.join("crossing.json");
        let mut json: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&scenario).unwrap()).unwrap();
        json["duration_s"] = 30.0.into();
        json["channel"] = "radio".into();
        json["link_cuts"] = serde_json::json!([{ "nodes": [5], "from_s": 10.0, "to_s": 20.0 }]);
        std::fs::write(&scenario, json.to_string()).unwrap();
        let (path, out, svg) = (
            scenario.to_str().unwrap(),
            dir.join("series.json"),
            dir.join("series.svg"),
        );
        let (out, svg) = (out.to_str().unwrap(), svg.to_str().unwrap());
        cli(&args(&[
            "custody-series",
            "--scenario",
            path,
            "--seed",
            "2",
            "--out",
            out,
            "--svg",
            svg,
        ]))
        .unwrap();
        let s: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(out).unwrap()).unwrap();
        assert_eq!(
            (
                &s["seed"],
                &s["windows_s"],
                s["arms"].as_array().unwrap().len()
            ),
            (&serde_json::json!(2), &serde_json::json!([[10.0, 20.0]]), 2)
        );
        let chart = std::fs::read_to_string(svg).unwrap();
        assert!(chart.starts_with("<svg") && chart.contains("link cut 0:10–0:20"));
        // `--out` is required, and checked before anything runs: the scenario is never read.
        let err = cli(&args(&["custody-series", "--scenario", "none.json"])).unwrap_err();
        assert!(err.0.starts_with("missing --out"), "{err}");
        let err = cli(&args(&[
            "custody-series",
            "--scenario",
            path,
            "--seeds",
            "2",
        ]))
        .unwrap_err();
        assert!(
            err.0.starts_with("unknown flag --seeds for custody-series"),
            "{err}"
        );
    }

    #[test]
    fn rejects_a_flag_the_command_does_not_accept() {
        let err = cli(&args(&["run", "--scenario", "x.json", "--seeed", "5"])).unwrap_err();
        assert!(err.0.starts_with("unknown flag --seeed for run"), "{err}");
        assert!(err.0.contains("usage: skein"), "{err}");
    }
}
