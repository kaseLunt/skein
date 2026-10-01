use skein_cli::{
    CliError, bench_links, bench_los, bench_steps, check_custody, digest_stream, handoff,
    load_bundle, read_inputs, ridge_world, run, write_test_world, write_web_fixtures,
};
use skein_engine::handoff::not_a_ridge_world;
use std::collections::BTreeMap;
use std::path::Path;
use std::process::ExitCode;
use std::sync::Arc;

const USAGE: &str = "usage: skein <command> [--flag value …]

commands:
  run           --scenario FILE --seed N [--ticks N] [--inputs FILE] [--out FILE]
  digest        --scenario FILE --seed N --ticks N [--inputs FILE] --out FILE
  bench         --scenario FILE [--seed N] [--ticks N] [--drones N]
  bench-los     --scenario FILE [--seed N] [--drones N] [--range M] [--rounds N]
  bench-links   --scenario FILE [--seed N] [--at-tick N] [--rounds N]
  handoff       (--scenario FILE | --ridge-height M) [--seeds N] [--first N] [--min F]
  check-custody --scenario FILE --seeds N --min F
  gen-test-tile --out DIR
  web-fixtures  --out DIR
  help";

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

fn cli(args: &[String]) -> Result<(), CliError> {
    let (command, rest) = args
        .split_first()
        .ok_or_else(|| CliError(USAGE.to_owned()))?;
    let flags = Flags::parse(rest)?;
    match command.as_str() {
        "run" | "digest" => {
            flags.accept(command, &["scenario", "seed", "ticks", "inputs", "out"])?;
            let bundle = Arc::new(load_bundle(Path::new(flags.required("scenario")?))?);
            let seed = flags.number("seed", 1u64)?;
            let ticks = flags.number("ticks", bundle.duration_ticks())?;
            let inputs = read_inputs(flags.get("inputs").map(Path::new), &bundle)?;
            if command == "run" {
                emit(
                    to_json(&run(bundle, seed, ticks, &inputs)?),
                    flags.get("out"),
                )
            } else {
                let stream = digest_stream(bundle, seed, ticks, &inputs)?;
                emit(
                    serde_json::to_string(&stream).expect("digests serialize"),
                    Some(flags.required("out")?),
                )
            }
        }
        "bench" => {
            flags.accept(command, &["scenario", "seed", "ticks", "drones"])?;
            let bundle = load_bundle(Path::new(flags.required("scenario")?))?;
            let drones = flags
                .get("drones")
                .map(|_| flags.number("drones", 0u32))
                .transpose()?;
            let result = bench_steps(
                &bundle,
                drones,
                flags.number("seed", 1u64)?,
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
            flags.accept(command, &["scenario", "seeds", "min"])?;
            let bundle = Arc::new(load_bundle(Path::new(flags.required("scenario")?))?);
            let min: f64 = flags
                .required("min")?
                .parse()
                .map_err(|_| CliError("--min: not a number".into()))?;
            let seeds: u64 = flags
                .required("seeds")?
                .parse()
                .map_err(|_| CliError("--seeds: not a number".into()))?;
            let c = check_custody(&bundle, seeds, min);
            emit(to_json(&c), None)?;
            if !c.passed {
                return Err(CliError(format!(
                    "mean custody fraction {} over {seeds} seeds is below the threshold {min}",
                    c.mean
                )));
            }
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

    #[test]
    fn handoff_refuses_a_bundle_that_is_not_the_ridge_world() {
        let dir = std::env::temp_dir().join("skein-cli-not-ridge");
        let _ = std::fs::remove_dir_all(&dir);
        write_test_world(&dir).unwrap();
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
    fn rejects_a_flag_the_command_does_not_accept() {
        let err = cli(&args(&["run", "--scenario", "x.json", "--seeed", "5"])).unwrap_err();
        assert!(err.0.starts_with("unknown flag --seeed for run"), "{err}");
        assert!(err.0.contains("usage: skein"), "{err}");
    }
}
