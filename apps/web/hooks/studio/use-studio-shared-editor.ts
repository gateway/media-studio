import { useEffect, useRef, useState } from "react";
import type { EditorTool } from "@/lib/studio-image-editor-marks";
import type { GuidanceMode } from "@/lib/studio-image-guidance";

export function useStudioSharedEditor(initialMode: GuidanceMode = "mask") {
  const [compact, setCompact] = useState(() => window.innerWidth < 860);
  const [slim, setSlim] = useState(true);
  const [focus, setFocus] = useState(false);
  const prior = useRef({ compact, slim });
  const [mode, setMode] = useState(initialMode);
  const [tool, setTool] = useState<EditorTool>("select");
  const [stroke, setStroke] = useState(56);
  function toggleFocus() {
    if (focus) { setCompact(prior.current.compact); setSlim(prior.current.slim); }
    else { prior.current = { compact, slim }; setCompact(true); setSlim(true); }
    setFocus(!focus);
  }
  function selectTool(value: EditorTool) {
    if (value === "brush") setMode("mask");
    if (["pen", "rectangle", "ellipse"].includes(value)) setMode("markup");
    setTool(value);
  }
  function changeMode(next: GuidanceMode) {
    setMode(next);
    if (tool !== "restore") setTool(next === "mask" ? "brush" : "pen");
  }
  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = overflow; };
  }, []);
  return { compact, setCompact, slim, setSlim, focus, toggleFocus, mode, setMode: changeMode, tool, setTool: selectTool, stroke, setStroke };
}
