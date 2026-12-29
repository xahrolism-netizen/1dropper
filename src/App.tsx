import { ShelfView } from "./components/ShelfView";
import { SettingsView } from "./components/SettingsView";

export function App() {
  const params = new URLSearchParams(window.location.search);
  const view = params.get("view");

  if (view === "settings") {
    return <SettingsView />;
  }
  return <ShelfView />;
}

export default App;
