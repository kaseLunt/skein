//! Browser facade over the Skein engine. Thin by design: all behavior lives in `skein-engine`.

use skein_engine::frame::{
    CONTACT_STRIDE, DRONE_STRIDE, FLEET_STRIDE, LINK_STRIDE, MESH_STRIDE, RADIO_LINK_STRIDE,
    TRACK_STRIDE, TRAIL_STRIDE, VEHICLE_STRIDE,
};
use skein_engine::jamming::{ExerciseInput, ScheduledExercise};
use skein_engine::links::{LossMethod, bench_nodes, bench_round};
use skein_engine::scenario::ScenarioBundle;
use skein_engine::sim::Sim;
use skein_model::msg::{OperatorInput, ScheduledInput};
use skein_model::radio::RadioParams;
use std::sync::Arc;
use wasm_bindgen::prelude::*;

fn js_err(e: impl std::fmt::Display) -> JsError {
    JsError::new(&e.to_string())
}

#[wasm_bindgen]
pub struct WasmSim {
    sim: Sim,
    scratch: Vec<f32>,
}

#[wasm_bindgen]
impl WasmSim {
    #[wasm_bindgen(constructor)]
    pub fn new(
        scenario_json: &str,
        terrain_header_json: &str,
        heights: &[u8],
        roads_json: &str,
        seed: u64,
    ) -> Result<WasmSim, JsError> {
        let bundle =
            ScenarioBundle::from_parts(scenario_json, terrain_header_json, heights, roads_json)
                .map_err(js_err)?;
        Ok(Self {
            sim: Sim::new(Arc::new(bundle), seed),
            scratch: Vec::new(),
        })
    }

    #[wasm_bindgen(js_name = engineVersion)]
    pub fn engine_version() -> String {
        skein_engine::ENGINE_VERSION.to_owned()
    }

    /// Floats per entity in each frame layer, for the web app to check against its own constants.
    #[wasm_bindgen(js_name = frameStrides)]
    pub fn frame_strides() -> String {
        format!(
            r#"{{"drone":{DRONE_STRIDE},"vehicle":{VEHICLE_STRIDE},"fleet":{FLEET_STRIDE},"track":{TRACK_STRIDE},"link":{LINK_STRIDE},"trail":{TRAIL_STRIDE},"contact":{CONTACT_STRIDE},"radioLink":{RADIO_LINK_STRIDE},"mesh":{MESH_STRIDE}}}"#
        )
    }

    /// White-cell exercise control; never delivered as an operator input.
    #[wasm_bindgen(js_name = checkExercise)]
    pub fn check_exercise(&self, json: &str) -> Result<(), JsError> {
        let exercise: ExerciseInput = serde_json::from_str(json).map_err(js_err)?;
        self.sim.check_exercise(&exercise).map_err(js_err)
    }

    /// Validate a prospective timeline branch against the applied registry alone.
    #[wasm_bindgen(js_name = checkExerciseAfterBranch)]
    pub fn check_exercise_after_branch(&self, json: &str) -> Result<(), JsError> {
        let exercise: ExerciseInput = serde_json::from_str(json).map_err(js_err)?;
        self.sim
            .check_exercise_after_branch(&exercise)
            .map_err(js_err)
    }

    pub fn inject(&mut self, json: &str) -> Result<u64, JsError> {
        let exercise: ExerciseInput = serde_json::from_str(json).map_err(js_err)?;
        self.sim.inject(exercise).map(|s| s.tick).map_err(js_err)
    }

    #[wasm_bindgen(js_name = scheduleExercise)]
    pub fn schedule_exercise(&mut self, tick: u64, json: &str) -> Result<(), JsError> {
        let exercise: ExerciseInput = serde_json::from_str(json).map_err(js_err)?;
        self.sim
            .schedule_exercise(ScheduledExercise { tick, exercise })
            .map_err(js_err)
    }

    #[wasm_bindgen(js_name = radioPicture)]
    pub fn radio_picture(&self) -> String {
        serde_json::to_string(&self.sim.radio_picture()).expect("finite station radio facts")
    }

    #[wasm_bindgen(js_name = interferenceTruth)]
    pub fn interference_truth(&self) -> String {
        serde_json::to_string(&self.sim.interference_truth()).expect("validated source facts")
    }

    pub fn tick(&self) -> u64 {
        self.sim.tick()
    }

    #[wasm_bindgen(js_name = durationTicks)]
    pub fn duration_ticks(&self) -> u64 {
        self.sim.duration_ticks()
    }

    #[wasm_bindgen(js_name = droneCount)]
    pub fn drone_count(&self) -> u32 {
        self.sim.drones().len() as u32
    }

    #[wasm_bindgen(js_name = vehicleCount)]
    pub fn vehicle_count(&self) -> u32 {
        self.sim.vehicles().len() as u32
    }

    #[wasm_bindgen(js_name = scenarioName)]
    pub fn scenario_name(&self) -> String {
        self.sim.bundle().scenario.name.clone()
    }

    /// The resolved search grid and sensor limits the operator view draws with (JSON;
    /// `skein_engine::query::ViewConfig`), so the web app restates no engine default.
    #[wasm_bindgen(js_name = viewConfigJson)]
    pub fn view_config_json(&self) -> Result<String, JsError> {
        serde_json::to_string(&self.sim.view_config()).map_err(js_err)
    }

    pub fn step(&mut self) {
        self.sim.step();
    }

    #[wasm_bindgen(js_name = stepN)]
    pub fn step_n(&mut self, n: u32) {
        for _ in 0..n {
            self.sim.step();
        }
    }

    /// Queue an operator input (serde JSON) for the next tick; returns that tick. An input the
    /// engine cannot apply is refused with a message naming the field.
    #[wasm_bindgen(js_name = applyInput)]
    pub fn apply_input(&mut self, input_json: &str) -> Result<u64, JsError> {
        let input: OperatorInput = serde_json::from_str(input_json).map_err(js_err)?;
        input.validate().map_err(js_err)?;
        Ok(self.sim.apply(input).map_err(js_err)?.tick)
    }

    /// Check an operator input (serde JSON) without applying it: its content, that the run
    /// reaches the tick it would be scheduled for, and, for high priority, that the operator
    /// picture still holds the track.
    #[wasm_bindgen(js_name = checkInput)]
    pub fn check_input(&self, input_json: &str) -> Result<(), JsError> {
        let input: OperatorInput = serde_json::from_str(input_json).map_err(js_err)?;
        input.validate().map_err(js_err)?;
        self.sim.check_input(&input).map_err(js_err)
    }

    #[wasm_bindgen(js_name = scheduleInput)]
    pub fn schedule_input(&mut self, tick: u64, input_json: &str) -> Result<(), JsError> {
        let input: OperatorInput = serde_json::from_str(input_json).map_err(js_err)?;
        input.validate().map_err(js_err)?;
        self.sim
            .schedule(ScheduledInput { tick, input })
            .map_err(js_err)
    }

    #[wasm_bindgen(js_name = clearPendingInputs)]
    pub fn clear_pending_inputs(&mut self) {
        self.sim.clear_pending_inputs();
    }

    #[wasm_bindgen(js_name = digestHex)]
    pub fn digest_hex(&self) -> String {
        self.sim.digest_hex()
    }

    pub fn snapshot(&self) -> Vec<u8> {
        self.sim.snapshot()
    }

    #[wasm_bindgen(js_name = loadSnapshot)]
    pub fn load_snapshot(&mut self, bytes: &[u8]) -> Result<(), JsError> {
        self.sim.load_snapshot(bytes).map_err(js_err)
    }

    pub fn drones(&mut self) -> js_sys::Float32Array {
        self.sim.write_drones(&mut self.scratch);
        js_sys::Float32Array::from(self.scratch.as_slice())
    }

    pub fn vehicles(&mut self) -> js_sys::Float32Array {
        self.sim.write_vehicles(&mut self.scratch);
        js_sys::Float32Array::from(self.scratch.as_slice())
    }

    #[wasm_bindgen(js_name = operatorTracks)]
    pub fn operator_tracks(&mut self) -> js_sys::Float32Array {
        self.sim.write_operator_tracks(&mut self.scratch);
        js_sys::Float32Array::from(self.scratch.as_slice())
    }

    #[wasm_bindgen(js_name = custodyLinks)]
    pub fn custody_links(&mut self) -> js_sys::Float32Array {
        self.sim.write_custody_links(&mut self.scratch);
        js_sys::Float32Array::from(self.scratch.as_slice())
    }

    #[wasm_bindgen(js_name = fleetPicture)]
    pub fn fleet_picture(&mut self) -> js_sys::Float32Array {
        self.sim.write_fleet_picture(&mut self.scratch);
        js_sys::Float32Array::from(self.scratch.as_slice())
    }

    /// Each operator track's last 60 s, in the track layer's order (M1.5 notes §2.3).
    pub fn trails(&mut self) -> js_sys::Float32Array {
        self.sim.write_trails(&mut self.scratch);
        js_sys::Float32Array::from(self.scratch.as_slice())
    }

    /// The tick of the trail layer's newest sample; 0 before the first.
    #[wasm_bindgen(js_name = trailTick)]
    pub fn trail_tick(&self) -> u32 {
        u32::try_from(self.sim.trail_tick()).unwrap_or(u32::MAX)
    }

    /// The station's knowledge of each drone it has heard, one row per `fleetPicture` row
    /// (`skein_engine::frame::CONTACT_STRIDE`, 8 codes a row). Picture lens.
    pub fn contact(&mut self) -> js_sys::Float32Array {
        self.sim.write_contact(&mut self.scratch);
        js_sys::Float32Array::from(self.scratch.as_slice())
    }

    /// The TRUE radio links (`skein_engine::frame::RADIO_LINK_STRIDE`, 5 floats a row): world
    /// truth, for the Truth lens only (M2 spec D1). Empty on the ideal channel.
    #[wasm_bindgen(js_name = radioLinks)]
    pub fn radio_links(&mut self) -> js_sys::Float32Array {
        self.sim.write_radio_links(&mut self.scratch);
        js_sys::Float32Array::from(self.scratch.as_slice())
    }

    /// The mesh readout and the station's antenna height, one row
    /// (`skein_engine::frame::MESH_STRIDE`, 5 floats). Picture lens.
    pub fn mesh(&mut self) -> js_sys::Float32Array {
        self.sim.write_mesh(&mut self.scratch);
        js_sys::Float32Array::from(self.scratch.as_slice())
    }

    /// What the station last heard from drone `id`, the card of a drone out of contact (JSON;
    /// `skein_engine::query::StationDroneInfo`); `undefined` for a drone it has never heard.
    /// Picture lens.
    #[wasm_bindgen(js_name = stationDroneJson)]
    pub fn station_drone_json(&self, id: u32) -> Option<String> {
        self.sim
            .station_drone_info(id)
            .and_then(|info| serde_json::to_string(&info).ok())
    }

    #[wasm_bindgen(js_name = drainEventsJson)]
    pub fn drain_events_json(&mut self) -> String {
        serde_json::to_string(&self.sim.drain_events()).unwrap_or_else(|_| "[]".to_owned())
    }

    #[wasm_bindgen(js_name = droneInfoJson)]
    pub fn drone_info_json(&self, id: u32) -> Option<String> {
        self.sim
            .drone_info(id)
            .and_then(|info| serde_json::to_string(&info).ok())
    }

    /// What drone `id` knows, for the "View as" lens (JSON; `skein_engine::query::DroneView`).
    #[wasm_bindgen(js_name = droneViewJson)]
    pub fn drone_view_json(&self, id: u32) -> Option<String> {
        self.sim
            .drone_view(id)
            .and_then(|view| serde_json::to_string(&view).ok())
    }

    /// Seconds since drone `id` last knew each grid cell observed (65535: never); empty for a
    /// drone without a coverage grid.
    #[wasm_bindgen(js_name = droneCoverage)]
    pub fn drone_coverage(&self, id: u32) -> js_sys::Uint16Array {
        let mut ages = Vec::new();
        self.sim.write_coverage_ages(id, &mut ages);
        js_sys::Uint16Array::from(ages.as_slice())
    }

    /// Messages sent by drones since the start, for the HUD's message rate.
    #[wasm_bindgen(js_name = droneMessagesSent)]
    pub fn drone_messages_sent(&self) -> f64 {
        self.sim.drone_messages_sent() as f64
    }

    /// One round of a link-budget method over the station and every drone as they are now, for
    /// `tools/perf/bench-links.mjs` (M2 spec §3.5). `method` is:
    /// - 0, line of sight;
    /// - 1, the knife-edge on the half-cell march;
    /// - 2, the knife-edge on the nearest-sample profile every `step_m`, culled at `cull_margin_db`.
    ///
    /// Returns the losses' sum; the script times the call. A step under 1 m (or not finite) and a
    /// margin under 0 are refused for every method, as a scenario's `radio` would be.
    #[wasm_bindgen(js_name = benchLinkRound)]
    pub fn bench_link_round(
        &self,
        method: u8,
        step_m: f64,
        cull_margin_db: f64,
    ) -> Result<f64, JsError> {
        self.bench_link_sum(method, step_m, cull_margin_db)
            .map_err(js_err)
    }
}

impl WasmSim {
    /// `benchLinkRound`'s body, which a native test can reach. The method's code and the radio at
    /// `step_m` and `cull_margin_db` come from JavaScript unchecked, so the radio is refused as a
    /// scenario's would be: a step of 0 or NaN never ends a profile, and one under 1 m saturates its
    /// sample count, so a release build would hang.
    fn bench_link_sum(&self, method: u8, step_m: f64, cull_margin_db: f64) -> Result<f64, String> {
        let m = LossMethod::from_code(method).ok_or("method must be 0, 1 or 2")?;
        let r = RadioParams {
            profile_step_m: step_m,
            cull_margin_db,
            ..RadioParams::default()
        };
        r.validate()?;
        Ok(bench_round(
            &self.sim.bundle().terrain,
            &bench_nodes(&self.sim),
            &r,
            m,
            step_m,
            cull_margin_db,
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::WasmSim;
    use skein_engine::links::{LossMethod, bench_nodes, bench_round};
    use skein_engine::testworld::test_ridges_files;
    use skein_model::radio::RadioParams;

    #[test]
    fn a_bench_round_refuses_a_step_that_would_hang_it() {
        let f = test_ridges_files();
        let built = WasmSim::new(
            &f.scenario_json,
            &f.terrain_header_json,
            &f.heights,
            &f.roads_json,
            1,
        );
        let Ok(sim) = built else {
            panic!("Test Ridges builds")
        };
        // From JavaScript a step of 0 or NaN never ends a profile, and a tiny one saturates its
        // count. Every method refuses them, as it refuses a margin under 0.
        for method in [0, 1, 2] {
            for step in [0.0, -10.0, f64::NAN, f64::INFINITY, 1e-9, 0.999] {
                let e = sim
                    .bench_link_sum(method, step, 2.0)
                    .expect_err("a step under 1 m");
                assert!(e.contains("radio.profile_step_m"), "{method}, {step}: {e}");
            }
            for margin in [f64::NAN, -0.5] {
                let e = sim
                    .bench_link_sum(method, 10.0, margin)
                    .expect_err("a margin under 0");
                assert!(
                    e.contains("radio.cull_margin_db"),
                    "{method}, {margin}: {e}"
                );
            }
        }
        assert_eq!(
            sim.bench_link_sum(3, 10.0, 2.0),
            Err("method must be 0, 1 or 2".to_owned())
        );
        // The defaults, the bounds and the levers pass, and the round is the engine's own.
        let (t, nodes) = (&sim.sim.bundle().terrain, bench_nodes(&sim.sim));
        for (step, margin) in [(10.0, 2.0), (1.0, 0.0), (20.0, 0.0)] {
            let engine = bench_round(
                t,
                &nodes,
                &RadioParams::default(),
                LossMethod::KnifeEdgeProfile,
                step,
                margin,
            );
            assert_eq!(
                sim.bench_link_sum(2, step, margin),
                Ok(engine),
                "{step} m, {margin} dB"
            );
        }
    }

    #[test]
    fn the_station_drone_card_is_json_with_the_contracts_fields() {
        let f = test_ridges_files();
        let built = WasmSim::new(
            &f.scenario_json,
            &f.terrain_header_json,
            &f.heights,
            &f.roads_json,
            1,
        );
        let Ok(mut sim) = built else {
            panic!("Test Ridges builds")
        };
        assert!(sim.station_drone_json(1).is_none(), "not heard yet");
        sim.step_n(30);
        let json = sim.station_drone_json(1).expect("drone 1 is heard");
        let v: serde_json::Value = serde_json::from_str(&json).unwrap();
        let mut keys: Vec<&str> = v.as_object().unwrap().keys().map(String::as_str).collect();
        keys.sort_unstable();
        assert_eq!(
            keys,
            [
                "activity",
                "climbed",
                "contact",
                "deaf",
                "footprint",
                "group",
                "heard_station",
                "held",
                "held_track",
                "id",
                "picture_pos",
                "pos",
                "radio",
                "relay",
                "reported_tick",
                "tick",
                "vel"
            ]
        );
        assert_eq!(
            (&v["id"], &v["tick"], &v["contact"], &v["group"]),
            (
                &serde_json::json!(1),
                &serde_json::json!(30),
                &serde_json::json!("Heard"),
                &serde_json::Value::Null
            )
        );
        assert!(sim.station_drone_json(0).is_none() && sim.station_drone_json(99).is_none());
    }

    #[test]
    fn frame_strides_are_json_the_web_app_can_check() {
        let v: serde_json::Value = serde_json::from_str(&WasmSim::frame_strides()).unwrap();
        assert_eq!(
            v,
            serde_json::json!({ "drone": 6, "vehicle": 6, "fleet": 5, "track": 14, "link": 4, "trail": 121, "contact": 8, "radioLink": 5, "mesh": 5 })
        );
    }
}
