import { useState, useCallback, useEffect, useMemo } from "react";
import { useMetricsStream } from "./hooks/useMetricsStream";
import { DashboardGrid } from "./components/DashboardGrid/DashboardGrid";
import { ControlBar, DEFAULT_SERVER } from "./components/ControlBar/ControlBar";
import { useLayoutStore } from "./store/useLayoutStore";
import { loadPresetJson } from "./utils/presets";
import {
  readKeyFromLocation,
  readServerFromLocation,
  withApiKey,
} from "./utils/streamUrl";

export default function App() {
  const [serverUrl, setServerUrl] = useState(
    () => readServerFromLocation(window.location) ?? DEFAULT_SERVER,
  );
  const [delayMs, setDelayMs] = useState(0);
  const [listening, setListening] = useState(true);
  // An OBS browser source runs on its own CEF profile with empty localStorage,
  // so a key saved in a normal browser never reaches it. The location takes
  // precedence to keep the OBS source URL fully self-describing.
  const [apiKey, setApiKey] = useState(
    () =>
      readKeyFromLocation(window.location) ??
      localStorage.getItem("overlays_api_key") ??
      "",
  );

  useEffect(() => {
    const name = new URLSearchParams(window.location.search).get("preset");
    if (!name) return;
    const json = loadPresetJson(name);
    if (json) useLayoutStore.getState().importState(json);
  }, []);

  const handleSave = useCallback((url: string, delay: number, key: string) => {
    setServerUrl(url);
    setDelayMs(delay);
    setApiKey(key);
    if (key) {
      localStorage.setItem("overlays_api_key", key);
    } else {
      localStorage.removeItem("overlays_api_key");
    }
  }, []);

  const effectiveUrl = useMemo(
    () => withApiKey(serverUrl, apiKey),
    [serverUrl, apiKey],
  );
  const { metrics } = useMetricsStream(effectiveUrl, listening, delayMs);

  return (
    <>
      <ControlBar
        serverUrl={serverUrl}
        delayMs={delayMs}
        apiKey={apiKey}
        listening={listening}
        onSave={handleSave}
        onListeningChange={setListening}
      />
      <DashboardGrid metrics={metrics} />
    </>
  );
}
