//! Browser facade over the Skein engine. Thin by design: all behavior lives in `skein-engine`.

use skein_engine::frame::{
    DRONE_STRIDE, FLEET_STRIDE, LINK_STRIDE, TRACK_STRIDE, TRAIL_STRIDE, VEHICLE_STRIDE,
};
use skein_engine::scenario::ScenarioBundle;
use skein_engine::sim::Sim;
use skein_model::msg::{OperatorInput, ScheduledInput};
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
            r#"{{"drone":{DRONE_STRIDE},"vehicle":{VEHICLE_STRIDE},"fleet":{FLEET_STRIDE},"track":{TRACK_STRIDE},"link":{LINK_STRIDE},"trail":{TRAIL_STRIDE}}}"#
        )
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
}

#[cfg(test)]
mod tests {
    use super::WasmSim;

    #[test]
    fn frame_strides_are_json_the_web_app_can_check() {
        let v: serde_json::Value = serde_json::from_str(&WasmSim::frame_strides()).unwrap();
        assert_eq!(
            v,
            serde_json::json!({ "drone": 6, "vehicle": 6, "fleet": 5, "track": 14, "link": 4, "trail": 121 })
        );
    }
}
