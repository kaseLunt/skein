use skein_cli::coverage::reach_margin_db;
use skein_cli::jammer_probe::probe_jammers;
use skein_cli::mast::{MAST_MIN_GAIN, MAST_MIN_OUT};
use skein_cli::reconnect::ReconnectBounds;
use skein_cli::{
    Arm, CliError, CustodyCheck, bench_links, bench_los, bench_steps, check_contact,
    check_custody_from, check_identity, check_intent, check_interference, check_mast,
    check_reconnect, coverage_map, custody_series, custody_svg, digest_stream, export_run_with,
    handoff, load_bundle, read_inputs, ridge_world, run, run_with_team_watch, write_test_world,
    write_web_fixtures,
};
use skein_engine::ScenarioBundle;
use skein_engine::handoff::not_a_ridge_world;
use skein_model::params::{Allocation, Fallback, Helpers};
use std::collections::BTreeMap;
use std::path::Path;
use std::process::ExitCode;
use std::sync::Arc;

const USAGE: &str = "usage: skein <command> [--flag value …]

commands:
  run           --scenario FILE --seed N [--ticks N] [--inputs FILE] [--out FILE] [--team-watch true] [ARM]
  digest        --scenario FILE --seed N --ticks N [--inputs FILE] --out FILE [ARM]
  bench         --scenario FILE [--seed N] [--warm-up N] [--ticks N] [--drones N]
  bench-los     --scenario FILE [--seed N] [--drones N] [--range M] [--rounds N]
  bench-links   --scenario FILE [--seed N] [--at-tick N] [--rounds N]
  probe-jammers --scenario FILE [--powers 1,10] [--out FILE]
  handoff       (--scenario FILE | --ridge-height M) [--seeds N] [--first N] [--min F]
  check-custody --scenario FILE --seeds N --min F [--first N] [ARM]
  check-identity --scenario FILE --seeds N [--first N] [--out FILE] [ARM]
  check-contact --scenario FILE --seeds N
  check-mast    --scenario FILE --seeds N
  check-intent  --scenario FILE --inputs FILE --seeds N [--max-p90 S]
  check-reconnect --scenario FILE --seeds N [--inputs FILE] [--max-median S --max-p90 S] [ARM]
  check-interference --scenario FILE [--seeds N] [--require-activation true] [ARM]
  custody-series --scenario FILE --seed N --out FILE [--svg FILE]
  coverage-map  --scenario FILE --out FILE [--cells true] [--jammers on] [--margin DB]
  export-run    --scenario FILE --seed N --out FILE [--every K] [--ticks N] [--deliveries true] [--inputs FILE] [ARM]
  gen-test-tile --out DIR
  web-fixtures  --out DIR
  help

ARM, a paired arm of the scenario: [--channel ideal|radio] [--mast off] [--cuts off] [--jammers off] [--helpers none|climb] [--altitudes default] [--allocation auction|central] [--fallback auction|none|solo] [--drones N]";

/// The flags that pick a paired arm (`ARM` in `USAGE`).
const ARM_FLAGS: [&str; 9] = [
    "channel",
    "mast",
    "cuts",
    "jammers",
    "helpers",
    "altitudes",
    "allocation",
    "fallback",
    "drones",
];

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
        helpers: match flags.get("helpers") {
            None => None,
            Some("none") => Some(Helpers::None),
            Some("climb") => Some(Helpers::Climb),
            Some(v) => {
                return Err(CliError(format!(
                    "--helpers takes none or climb, found {v}"
                )));
            }
        },
        default_altitudes: match flags.get("altitudes") {
            None => false,
            Some("default") => true,
            Some(v) => {
                return Err(CliError(format!("--altitudes takes default, found {v}")));
            }
        },
        allocation: match flags.get("allocation") {
            None => None,
            Some("auction") => Some(Allocation::Auction),
            Some("central") => Some(Allocation::Central),
            Some(v) => {
                return Err(CliError(format!(
                    "--allocation takes auction or central, found {v}"
                )));
            }
        },
        fallback: match flags.get("fallback") {
            None => None,
            Some("auction") => Some(Fallback::Auction),
            Some("none") => Some(Fallback::None),
            Some("solo") => Some(Fallback::Solo),
            Some(v) => {
                return Err(CliError(format!(
                    "--fallback takes auction, none or solo, found {v}"
                )));
            }
        },
        drones: match flags.get("drones") {
            None => None,
            Some(v) => match v.parse::<u32>() {
                Ok(n) if n >= 1 => Some(n),
                _ => {
                    return Err(CliError(format!(
                        "--drones takes a whole number of at least 1, found {v}"
                    )));
                }
            },
        },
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
        &[&["scenario", "seeds", "min", "first"][..], &ARM_FLAGS].concat(),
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
    let mut c = check_custody_from(&bundle, flags.number("first", 1u64)?, seeds, min);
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
            // What the team watched is a reading of `run`'s alone.
            let own: &[&str] = if command == "run" {
                &["scenario", "seed", "ticks", "inputs", "out", "team-watch"]
            } else {
                &["scenario", "seed", "ticks", "inputs", "out"]
            };
            flags.accept(command, &[own, &ARM_FLAGS].concat())?;
            let team_watch = match flags.get("team-watch") {
                None => false,
                Some("true") => true,
                Some(v) => return Err(CliError(format!("--team-watch takes true, found {v}"))),
            };
            let arm = arm(&flags)?;
            let bundle = arm_bundle(&flags, &arm)?;
            let seed = flags.number("seed", 1u64)?;
            let ticks = flags.number("ticks", bundle.duration_ticks())?;
            let inputs = read_inputs(flags.get("inputs").map(Path::new), &bundle)?;
            if command == "run" {
                let mut summary = if team_watch {
                    run_with_team_watch(bundle, seed, ticks, &inputs)?
                } else {
                    run(bundle, seed, ticks, &inputs)?
                };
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
            )?;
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
        "check-identity" => {
            flags.accept(
                command,
                &[&["scenario", "seeds", "first", "out"][..], &ARM_FLAGS].concat(),
            )?;
            // Refused before the scenario is read, so a typo costs no run.
            let seeds: u64 = flags
                .required("seeds")?
                .parse()
                .map_err(|_| CliError("--seeds: not a number".into()))?;
            if seeds == 0 {
                return Err(CliError("--seeds must be at least 1".into()));
            }
            let first = flags.number("first", 1u64)?;
            let arm = arm(&flags)?;
            let bundle = arm_bundle(&flags, &arm)?;
            let mut c = check_identity(&bundle, first, seeds);
            c.arm = arm.name();
            emit(to_json(&c), flags.get("out"))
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
        "check-mast" => {
            flags.accept(command, &["scenario", "seeds"])?;
            let bundle = Arc::new(load_bundle(Path::new(flags.required("scenario")?))?);
            let c = check_mast(&bundle, flags.number("seeds", 20u64)?)?;
            emit(to_json(&c), None)?;
            if !c.passed {
                return Err(CliError(format!(
                    "before the raise fewer than {MAST_MIN_OUT} silent drones were in groups of two or more, a drone the station did not hear was still unheard {} s after it, or the station heard less than {MAST_MIN_GAIN} more of the fleet with the mast than without it",
                    c.bound_s
                )));
            }
            Ok(())
        }
        "check-intent" => {
            flags.accept(command, &["scenario", "inputs", "seeds", "max-p90"])?;
            let bundle = Arc::new(load_bundle(Path::new(flags.required("scenario")?))?);
            let inputs = read_inputs(Some(Path::new(flags.required("inputs")?)), &bundle)?;
            let max = flags
                .get("max-p90")
                .map(|v| {
                    v.parse::<f64>()
                        .map_err(|e| CliError(format!("--max-p90: {e}")))
                })
                .transpose()?;
            let c = check_intent(&bundle, &inputs, flags.number("seeds", 34u64)?, max)?;
            emit(to_json(&c), None)?;
            if !c.passed {
                return Err(CliError(format!(
                    "intent delivery failed: p90 {:?} s against {} s, or an undelivered version or coverage",
                    c.p90_s, c.bound_s
                )));
            }
            Ok(())
        }
        "check-interference" => {
            flags.accept(
                command,
                &[&["scenario", "seeds", "require-activation"][..], &ARM_FLAGS].concat(),
            )?;
            let require_activation = match flags.get("require-activation") {
                None => false,
                Some("true") => true,
                Some(value) => {
                    return Err(CliError(format!(
                        "--require-activation takes true, found {value}"
                    )));
                }
            };
            let arm = arm(&flags)?;
            let bundle = arm_bundle(&flags, &arm)?;
            let mut check = check_interference(&bundle, flags.number("seeds", 20u64)?)?;
            if require_activation {
                check.require_activation();
            }
            check.arm = arm.name();
            emit(to_json(&check), None)?;
            if !check.passed {
                return Err(CliError("interference gate failed: an unexplained or quiet-region raise, more than one noise-explained raise in the arm, no region within 60 s of activation, or a required activation was not met in every seed".into()));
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
        "coverage-map" => {
            flags.accept(command, &["scenario", "out", "cells", "jammers", "margin"])?;
            let out = flags.required("out")?;
            let cells = match flags.get("cells") {
                None => false,
                Some("true") => true,
                Some(v) => return Err(CliError(format!("--cells takes true, found {v}"))),
            };
            let jammed = match flags.get("jammers") {
                None => false,
                Some("on") => true,
                Some(v) => return Err(CliError(format!("--jammers takes on, found {v}"))),
            };
            let margin = flags.number::<f64>("margin", f64::NAN)?;
            if flags.get("margin").is_some() && !margin.is_finite() {
                return Err(CliError(format!(
                    "--margin takes a finite number of dB, found {}",
                    flags.get("margin").unwrap_or_default()
                )));
            }
            let bundle = load_bundle(Path::new(flags.required("scenario")?))?;
            let margin = if margin.is_finite() {
                margin
            } else {
                reach_margin_db(&bundle.scenario.radio)
            };
            let map = coverage_map(&bundle, cells, margin, jammed);
            emit(to_json(&map), Some(out))
        }
        "check-reconnect" => {
            flags.accept(
                command,
                &[
                    &["scenario", "seeds", "inputs", "max-median", "max-p90"][..],
                    &ARM_FLAGS,
                ]
                .concat(),
            )?;
            let arm = arm(&flags)?;
            let bundle = arm_bundle(&flags, &arm)?;
            let inputs = read_inputs(flags.get("inputs").map(Path::new), &bundle)?;
            let bound = |flag: &str| {
                flags
                    .get(flag)
                    .map(|v| {
                        v.parse::<f64>()
                            .map_err(|e| CliError(format!("--{flag}: {e}")))
                    })
                    .transpose()
            };
            let bounds = match (bound("max-median")?, bound("max-p90")?) {
                (Some(_), Some(_)) => Some(ReconnectBounds {
                    median_s: bound("max-median")?,
                    p90_s: bound("max-p90")?,
                }),
                (None, None) => None,
                _ => return Err(CliError("--max-median and --max-p90 go together".into())),
            };
            let mut c = check_reconnect(&bundle, &inputs, flags.number("seeds", 100u64)?, bounds)?;
            c.arm = arm.name();
            emit(to_json(&c), None)?;
            // The first baseline measures; it gates only against bounds given.
            if !c.passed && bounds.is_some() {
                return Err(CliError(format!(
                    "time to reconnect failed: median {:?} s, p90 {:?} s, {} without an episode, {} censored, {} with a later cut",
                    c.median_s, c.p90_s, c.no_episode, c.censored, c.later_cut_seeds
                )));
            }
            Ok(())
        }
        "export-run" => {
            flags.accept(
                command,
                &[
                    &[
                        "scenario",
                        "seed",
                        "out",
                        "every",
                        "ticks",
                        "deliveries",
                        "inputs",
                    ][..],
                    &ARM_FLAGS,
                ]
                .concat(),
            )?;
            // Refused before the scenario is read, so a typo costs no run.
            let out = flags.required("out")?;
            let every = flags.number("every", 1u64)?;
            if every == 0 {
                return Err(CliError("--every must be at least 1".into()));
            }
            let arm = arm(&flags)?;
            let bundle = arm_bundle(&flags, &arm)?;
            let seed = flags.number("seed", 1u64)?;
            let ticks = flags.number("ticks", bundle.duration_ticks())?;
            let scenario = Path::new(flags.required("scenario")?);
            let deliveries = match flags.get("deliveries") {
                None => false,
                Some("true") => true,
                Some(v) => return Err(CliError(format!("--deliveries takes true, found {v}"))),
            };
            let inputs = read_inputs(flags.get("inputs").map(Path::new), &bundle)?;
            let end = export_run_with(
                bundle,
                scenario,
                seed,
                ticks,
                every,
                &arm,
                Path::new(out),
                deliveries,
                &inputs,
            )?;
            println!(
                "wrote {out}: {} tick records to tick {}, final digest {}",
                end.records, end.last_tick, end.final_digest
            );
            Ok(())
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
    fn check_identity_writes_each_seeds_count_for_the_arm_and_refuses_what_it_cannot_run() {
        let dir = World::new("skein-cli-check-identity");
        let scenario = dir.join("crossing.json");
        let out = dir.join("identity.json");
        cli(&args(&[
            "check-identity",
            "--scenario",
            scenario.to_str().unwrap(),
            "--seeds",
            "2",
            "--first",
            "5",
            "--drones",
            "4",
            "--out",
            out.to_str().unwrap(),
        ]))
        .unwrap();
        let c: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&out).unwrap()).unwrap();
        assert_eq!((&c["arm"], &c["drones"]), (&"drones 4".into(), &4.into()));
        let seeds: Vec<&serde_json::Value> = c["seeds"]
            .as_array()
            .unwrap()
            .iter()
            .map(|s| &s["seed"])
            .collect();
        assert_eq!(seeds, [5, 6]);
        assert_eq!(c["seeds"][1]["identity"]["ticks"], c["ticks"]);
        // Refused before any scenario is read: `x.json` does not exist.
        let refused = |list: &[&str]| {
            let mut all = vec!["check-identity", "--scenario", "x.json"];
            all.extend(list);
            cli(&args(&all)).unwrap_err().0
        };
        assert_eq!(refused(&["--seeds", "0"]), "--seeds must be at least 1");
        assert_eq!(refused(&["--seeds", "many"]), "--seeds: not a number");
        assert!(refused(&[]).starts_with("missing --seeds"));
        assert!(refused(&["--seeds", "2", "--min", "0.8"]).starts_with("unknown flag --min"));
        assert_eq!(
            refused(&["--seeds", "2", "--drones", "0"]),
            "--drones takes a whole number of at least 1, found 0"
        );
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
                helpers: None,
                default_altitudes: false,
                allocation: None,
                fallback: None,
                drones: None,
            }
        );
        let twelve = pick(&["--allocation", "central", "--drones", "12"]).unwrap();
        assert_eq!(twelve.drones, Some(12));
        assert_eq!(
            twelve.name().as_deref(),
            Some("allocation central, drones 12")
        );
        for refused in ["0", "-3", "12.5", "many", ""] {
            assert_eq!(
                pick(&["--drones", refused]).unwrap_err().0,
                format!("--drones takes a whole number of at least 1, found {refused}")
            );
        }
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
        assert_eq!(
            pick(&["--helpers", "none"]).unwrap().helpers,
            Some(Helpers::None)
        );
        assert_eq!(
            pick(&["--helpers", "climb"]).unwrap().helpers,
            Some(Helpers::Climb)
        );
        assert_eq!(
            err(&["--helpers", "full"]),
            "--helpers takes none or climb, found full"
        );
        assert!(pick(&["--altitudes", "default"]).unwrap().default_altitudes);
        assert_eq!(
            err(&["--altitudes", "250"]),
            "--altitudes takes default, found 250"
        );
        assert_eq!(
            pick(&["--allocation", "central"]).unwrap().allocation,
            Some(Allocation::Central)
        );
        assert_eq!(
            pick(&["--allocation", "auction"]).unwrap().allocation,
            Some(Allocation::Auction)
        );
        assert_eq!(
            err(&["--allocation", "station"]),
            "--allocation takes auction or central, found station"
        );
        let alone = pick(&["--allocation", "central", "--fallback", "none"]).unwrap();
        assert_eq!(
            (alone.allocation, alone.fallback),
            (Some(Allocation::Central), Some(Fallback::None))
        );
        assert_eq!(
            alone.name().as_deref(),
            Some("allocation central, fallback none")
        );
        assert_eq!(
            pick(&["--fallback", "auction"]).unwrap().fallback,
            Some(Fallback::Auction)
        );
        let solo = pick(&["--allocation", "central", "--fallback", "solo"]).unwrap();
        assert_eq!(solo.fallback, Some(Fallback::Solo));
        assert_eq!(
            solo.name().as_deref(),
            Some("allocation central, fallback solo")
        );
        assert_eq!(
            err(&["--fallback", "search"]),
            "--fallback takes auction, none or solo, found search"
        );
        // What the team watched is asked of `run` alone, and only by `true`.
        let err = cli(&args(&[
            "run",
            "--scenario",
            "x.json",
            "--team-watch",
            "yes",
        ]))
        .unwrap_err();
        assert_eq!(err.0, "--team-watch takes true, found yes");
        let err = cli(&args(&[
            "digest",
            "--scenario",
            "x.json",
            "--team-watch",
            "true",
        ]))
        .unwrap_err();
        assert!(
            err.0.starts_with("unknown flag --team-watch for digest"),
            "{err}"
        );
        // Only run, digest, check-custody and check-interference take an arm.
        let err = cli(&args(&["bench", "--scenario", "x.json", "--mast", "off"])).unwrap_err();
        assert!(err.0.starts_with("unknown flag --mast for bench"), "{err}");
    }

    #[test]
    fn the_contested_gate_flag_refuses_disabled_or_never_active_sources() {
        let dir = World::new("skein-cli-contested-gate");
        let path = dir.join("crossing.json");
        let mut scenario: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        scenario["channel"] = "radio".into();
        scenario["duration_s"] = 5.0.into();
        scenario["jammers"] = serde_json::json!([{
            "site": {"e": 1000.0, "n": 1000.0}, "on": [[10.0, 20.0]]
        }]);
        std::fs::write(&path, scenario.to_string()).unwrap();
        let base = [
            "check-interference",
            "--scenario",
            path.to_str().unwrap(),
            "--seeds",
            "1",
        ];
        for arm in [&[][..], &["--jammers", "off"][..]] {
            cli(&args(&[&base[..], arm].concat())).unwrap();
            let err = cli(&args(
                &[&base[..], arm, &["--require-activation", "true"]].concat(),
            ))
            .unwrap_err();
            assert!(err.0.contains("required activation was not met"), "{err}");
        }
        let err = cli(&args(
            &[&base[..], &["--require-activation", "false"]].concat(),
        ))
        .unwrap_err();
        assert!(err.0.starts_with("--require-activation takes true"));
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

    /// CI's reconnect step relies on the command's exit code: it fails against bounds it is given, and only then.
    #[test]
    fn check_reconnect_fails_the_command_when_a_bound_is_not_met_and_never_without_bounds() {
        let dir = World::new("skein-cli-reconnect");
        // Crossing, 60 s long, on the radio, the station cut off from every drone over [20, 40) s: each seed's team is
        // cut off 5 s into the cut and heard again when it ends, about 16 s later.
        let scenario = dir.join("crossing.json");
        let mut json: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&scenario).unwrap()).unwrap();
        json["duration_s"] = 60.0.into();
        json["channel"] = "radio".into();
        json["link_cuts"] = serde_json::json!([{ "nodes": [0], "from_s": 20.0, "to_s": 40.0 }]);
        std::fs::write(&scenario, json.to_string()).unwrap();
        let path = scenario.to_str().unwrap();
        let check = |bounds: &[&str]| {
            let mut a = args(&["check-reconnect", "--scenario", path, "--seeds", "2"]);
            a.extend(args(bounds));
            cli(&a)
        };
        assert!(
            check(&[]).is_ok(),
            "the first baseline measures and gates nothing"
        );
        assert!(check(&["--max-median", "20", "--max-p90", "20"]).is_ok());
        let err = check(&["--max-median", "10", "--max-p90", "20"]).unwrap_err();
        assert!(
            err.0.starts_with("time to reconnect failed: median Some(1"),
            "{err}"
        );
        let err = check(&["--max-median", "20", "--max-p90", "10"]).unwrap_err();
        assert!(err.0.starts_with("time to reconnect failed"), "{err}");
        let err = check(&["--max-median", "20"]).unwrap_err();
        assert_eq!(err.0, "--max-median and --max-p90 go together");
    }

    /// `--max-median` bounds the median and `--max-p90` the p90, not the other way round. Stranded cut short at 70 s,
    /// seeds 1 and 2: heard again after 12.9 s and 21.1 s, so the median is 12.9 s and the p90 21.1 s.
    #[test]
    fn check_reconnect_holds_the_median_to_max_median_and_the_p90_to_max_p90() {
        let dir = World::new("skein-cli-reconnect-bounds");
        let mut json = committed_json("stranded");
        json["duration_s"] = 70.0.into();
        let scenario = dir.join("stranded-70-s.json");
        std::fs::write(&scenario, json.to_string()).unwrap();
        let path = scenario.to_str().unwrap();
        let check = |median: &str, p90: &str| {
            cli(&args(&[
                "check-reconnect",
                "--scenario",
                path,
                "--seeds",
                "2",
                "--max-median",
                median,
                "--max-p90",
                p90,
            ]))
        };
        assert!(check("13", "22").is_ok());
        let err = check("12", "22").unwrap_err();
        assert!(
            err.0
                .starts_with("time to reconnect failed: median Some(12.9) s, p90 Some(21.1) s"),
            "{err}"
        );
        assert!(check("13", "21").is_err());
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
    fn coverage_map_takes_cells_true_or_nothing_and_needs_its_out_file() {
        // Both are refused before the scenario is read, so no map is computed.
        let err = |list: &[&str]| cli(&args(list)).unwrap_err().0;
        let base = [
            "coverage-map",
            "--scenario",
            "none.json",
            "--out",
            "map.json",
        ];
        assert_eq!(
            err(&[&base[..], &["--cells", "yes"]].concat()),
            "--cells takes true, found yes"
        );
        assert_eq!(
            err(&[&base[..], &["--jammers", "off"]].concat()),
            "--jammers takes on, found off"
        );
        assert_eq!(
            err(&[&base[..], &["--margin", "wide"]].concat()),
            "--margin: not a number: wide"
        );
        assert_eq!(
            err(&[&base[..], &["--margin", "NaN"]].concat()),
            "--margin takes a finite number of dB, found NaN"
        );
        assert!(err(&base[..3]).starts_with("missing --out"));
        assert!(
            err(&base).starts_with("none.json: "),
            "only then is the scenario read"
        );
    }

    /// A directory of this test process's own under the system's temporary directory, removed when dropped.
    struct Scratch(std::path::PathBuf);

    impl Scratch {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
    }

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    /// Far Valleys' scenario with its tiles by absolute path, so a copy runs from a scratch directory.
    fn far_valleys_json() -> serde_json::Value {
        committed_json("far-valleys")
    }

    /// A committed scenario's JSON, its terrain and roads as absolute paths, so that an edited copy loads from anywhere.
    fn committed_json(name: &str) -> serde_json::Value {
        let scenarios = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../scenarios");
        let mut json: serde_json::Value = serde_json::from_str(
            &std::fs::read_to_string(scenarios.join(format!("{name}.json"))).unwrap(),
        )
        .unwrap();
        for key in ["terrain", "roads"] {
            json[key] = scenarios
                .join(json[key].as_str().unwrap())
                .to_str()
                .unwrap()
                .into();
        }
        json
    }

    #[test]
    fn coverage_map_writes_the_map_at_the_scenarios_own_margin_and_no_cells_unless_asked() {
        // Far Valleys with its tiles by absolute path and a radio whose hysteresis is 3.5 dB: the command reads the map
        // at the scenario's own margin (`reach_margin_db`), and without `--cells` writes no cell margins.
        let dir = Scratch::new("skein-cli-coverage");
        let mut json = far_valleys_json();
        json["radio"] = serde_json::json!({ "hysteresis_db": 3.5 });
        let (scenario, out) = (dir.0.join("far-valleys.json"), dir.0.join("map.json"));
        std::fs::write(&scenario, json.to_string()).unwrap();
        cli(&args(&[
            "coverage-map",
            "--scenario",
            scenario.to_str().unwrap(),
            "--out",
            out.to_str().unwrap(),
        ]))
        .unwrap();
        let written: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&out).unwrap()).unwrap();
        // The same map through the same JSON, so equal values mean equal figures.
        let map = coverage_map(&load_bundle(&scenario).unwrap(), false, 3.5, false);
        let expected: serde_json::Value = serde_json::from_str(&to_json(&map)).unwrap();
        assert_eq!(written["margin_db"], 3.5);
        assert_eq!(
            written["jammed"], false,
            "no jammer flag, no jammed reading"
        );
        // `--margin` reads the same map at another margin, and `--jammers on` marks it jammed.
        let run = |extra: &[&str]| -> serde_json::Value {
            cli(&args(
                &[
                    &[
                        "coverage-map",
                        "--scenario",
                        scenario.to_str().unwrap(),
                        "--out",
                        out.to_str().unwrap(),
                    ][..],
                    extra,
                ]
                .concat(),
            ))
            .unwrap();
            serde_json::from_str(&std::fs::read_to_string(&out).unwrap()).unwrap()
        };
        let other = run(&["--margin", "-2", "--jammers", "on"]);
        let want = coverage_map(&load_bundle(&scenario).unwrap(), false, -2.0, true);
        let want: serde_json::Value = serde_json::from_str(&to_json(&want)).unwrap();
        assert_eq!(other["margin_db"], -2.0);
        assert_eq!(other["jammed"], true);
        assert_eq!(other["layers"], want["layers"]);
        assert_eq!(other["areas"], want["areas"]);
        assert_eq!(written["layers"], expected["layers"]);
        assert_eq!(written["areas"], expected["areas"]);
        let layers = written["layers"].as_array().unwrap();
        assert!(
            !layers.is_empty()
                && layers.iter().all(|l| l["base_db"] == serde_json::json!([])
                    && l["mast_db"] == serde_json::json!([]))
        );
    }

    #[test]
    fn check_mast_fails_the_command_when_the_gate_fails() {
        // Far Valleys with the mast raised at 60 s and the run lasting 40 s past it, as `mast`'s tests cut it: the team,
        // silent since about 25 s, is heard within the bound.
        let dir = Scratch::new("skein-cli-mast");
        let mut json = far_valleys_json();
        json["mast"]["up_at_s"] = 60.0.into();
        json["duration_s"] = 100.0.into();
        let scenario = dir.0.join("far-valleys.json");
        std::fs::write(&scenario, json.to_string()).unwrap();
        let path = scenario.to_str().unwrap();
        let check = || cli(&args(&["check-mast", "--scenario", path, "--seeds", "1"]));
        assert!(check().is_ok());
        // Drone 6 cut from every node until 8 s after the raise is not heard within the bound: the gate fails, and the
        // command with it.
        json["link_cuts"] = serde_json::json!([{ "nodes": [6], "from_s": 0.0, "to_s": 68.0 }]);
        std::fs::write(&scenario, json.to_string()).unwrap();
        let err = check().unwrap_err();
        assert!(
            err.0
                .contains("a drone the station did not hear was still unheard 5 s after it"),
            "{err}"
        );
        let err = cli(&args(&["check-mast", "--scenario", path, "--min", "1"])).unwrap_err();
        assert!(
            err.0.starts_with("unknown flag --min for check-mast"),
            "{err}"
        );
    }

    #[test]
    fn export_run_writes_the_arm_and_refuses_every_0_an_unknown_flag_and_a_missing_out() {
        let err = |list: &[&str]| cli(&args(list)).unwrap_err().0;
        // Each refused before the scenario is read: there is none.
        let base = [
            "export-run",
            "--scenario",
            "none.json",
            "--out",
            "run.jsonl",
        ];
        assert!(err(&base[..3]).starts_with("missing --out"));
        assert_eq!(
            err(&[&base[..], &["--every", "0"]].concat()),
            "--every must be at least 1"
        );
        assert_eq!(
            err(&[&base[..], &["--every", "x"]].concat()),
            "--every: not a number: x"
        );
        assert!(
            err(&[&base[..], &["--seeds", "2"]].concat())
                .starts_with("unknown flag --seeds for export-run")
        );
        assert!(
            err(&base).starts_with("none.json: "),
            "only then is the scenario read"
        );
        // Crossing for 20 ticks, a record every 10, on its radio arm: the header names the arm. A cadence
        // longer than the run, or one that does not divide it, is refused.
        let dir = World::new("skein-cli-export-run");
        let (scenario, out) = (dir.join("crossing.json"), dir.join("run.jsonl"));
        let (scenario, out) = (scenario.to_str().unwrap(), out.to_str().unwrap());
        let export = |extra: &[&str]| {
            let base = ["export-run", "--scenario", scenario, "--out", out];
            cli(&args(&[&base[..], &["--ticks", "20"], extra].concat()))
        };
        export(&["--every", "10", "--channel", "radio", "--seed", "3"]).unwrap();
        let text = std::fs::read_to_string(out).unwrap();
        let lines: Vec<serde_json::Value> = (text.lines())
            .map(|l| serde_json::from_str(l).unwrap())
            .collect();
        let header = &lines[0];
        assert_eq!(
            (
                &header["scenario"]["file"],
                &header["arm"],
                &header["channel"],
                &header["seed"],
                &header["ticks"],
                &header["every"]
            ),
            (
                &"crossing.json".into(),
                &"radio".into(),
                &"radio".into(),
                &3.into(),
                &20.into(),
                &10.into()
            )
        );
        let ticks: Vec<&serde_json::Value> = lines[1..3].iter().map(|r| &r["tick"]).collect();
        assert_eq!(ticks, [10, 20]);
        assert_eq!((lines.len(), &lines[3]["records"]), (4, &2.into()));
        assert_eq!(
            export(&["--every", "21"]).unwrap_err().0,
            format!("{out}: an export every 21 ticks of a 20-tick run would hold no tick record")
        );
        assert_eq!(
            export(&["--every", "7"]).unwrap_err().0,
            format!(
                "{out}: an export every 7 ticks of a 20-tick run would drop the changes after its \
                 last record, at tick 14: the cadence must divide the run"
            )
        );
    }

    #[test]
    fn export_run_runs_the_scenarios_duration_at_seed_1_by_default() {
        // Crossing 2 s long, with neither `--ticks` nor `--seed`: the run is the scenario's 20 ticks at
        // seed 1, as `skein run`'s. Kills a default `--ticks` other than the scenario's duration (review
        // M-3's R20); full-length exports rely on it.
        let dir = World::new("skein-cli-export-run-defaults");
        let path = dir.join("crossing.json");
        let mut json: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        json["duration_s"] = 2.0.into();
        std::fs::write(&path, json.to_string()).unwrap();
        let out = dir.join("run.jsonl");
        let (path, out) = (path.to_str().unwrap(), out.to_str().unwrap());
        cli(&args(&["export-run", "--scenario", path, "--out", out])).unwrap();
        let text = std::fs::read_to_string(out).unwrap();
        let line = |l: Option<&str>| serde_json::from_str::<serde_json::Value>(l.unwrap()).unwrap();
        let (header, end) = (line(text.lines().next()), line(text.lines().last()));
        assert_eq!(
            (&header["ticks"], &header["seed"], &end["last_tick"]),
            (&20.into(), &1.into(), &20.into())
        );
    }

    #[test]
    fn rejects_a_flag_the_command_does_not_accept() {
        let err = cli(&args(&["run", "--scenario", "x.json", "--seeed", "5"])).unwrap_err();
        assert!(err.0.starts_with("unknown flag --seeed for run"), "{err}");
        assert!(err.0.contains("usage: skein"), "{err}");
    }
}
