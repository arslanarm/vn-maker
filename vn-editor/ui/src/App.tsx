import { useEffect } from "react";
import { useEditor } from "./store";
import { Shell } from "./screens/Shell";
import { Welcome } from "./screens/Welcome";

export function App() {
  const snapshot = useEditor((state) => state.snapshot);
  const loadRecent = useEditor((state) => state.loadRecent);

  useEffect(() => {
    void loadRecent();
  }, [loadRecent]);

  return snapshot ? <Shell /> : <Welcome />;
}
