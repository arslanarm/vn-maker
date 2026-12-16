import { useState } from "react";
import { AssetThumb, ControlRow, DraggableNumber, FreePlacePad, HintLine, InsetSides, NinePointPad, PaceCurves, ScopeNote, Segments, SliderNumber, Stepper, Swatch, Switch, TimeSlider, type Anchor, type Hint, type Insets, type Pace, type Point } from "./controls";

export function ControlsSheet() {
  const [size, setSize] = useState(18);
  const [spacing, setSpacing] = useState(8);
  const [width, setWidth] = useState(2);
  const [color, setColor] = useState("#5bb6ff");
  const [align, setAlign] = useState<"left" | "center" | "right">("center");
  const [shadow, setShadow] = useState(true);
  const [anchor, setAnchor] = useState<Anchor>("center");
  const [point, setPoint] = useState<Point>({ x: 50, y: 50 });
  const [insets, setInsets] = useState<Insets>({ top: 8, right: 12, bottom: 8, left: 12 });
  const [asset, setAsset] = useState("frame.png");
  const [time, setTime] = useState(0.4);
  const [pace, setPace] = useState<Pace>("smooth");
  const [hint, setHint] = useState<Hint | null>(null);
  return (
    <div className="v2-controls-sheet" data-testid="v2-controls-sheet">
      <h1>Editor v2 controls</h1>
      <div className="v2-demo"><h4>Slider + number</h4><ControlRow label="Font size" changed scope="here" onReset={() => setSize(18)} hint={{ title: "Font size", text: "Size of the dialogue text.", range: "8–120 px" }} onHint={setHint}><SliderNumber label="Font size" value={size} min={8} max={120} unit="px" mark={30} onChange={setSize} /></ControlRow><ScopeNote scope="here">Changed in this scene only.</ScopeNote></div>
      <div className="v2-demo"><h4>Draggable number</h4><ControlRow label="Spacing" changed={spacing !== 8} onReset={() => setSpacing(8)}><DraggableNumber label="Spacing" value={spacing} min={0} max={60} unit="px" onChange={setSpacing} /></ControlRow></div>
      <div className="v2-demo"><h4>Stepper</h4><ControlRow label="Width" changed={width !== 2} onReset={() => setWidth(2)}><Stepper label="Width" value={width} min={0} max={10} unit="px" onChange={setWidth} /></ControlRow></div>
      <div className="v2-demo"><h4>Swatch</h4><ControlRow label="Colour" changed scope="all" onReset={() => setColor("#5bb6ff")}><Swatch label="Colour" value={color} palette={["#5bb6ff", "#dba0ff", "#f1bd55", "#6fd09a", "#f0efec"]} onChange={setColor} /></ControlRow></div>
      <div className="v2-demo"><h4>Border row</h4><ControlRow label="Border"><Swatch label="Border colour" value={color} onChange={setColor} /><DraggableNumber label="Border width" value={width} min={0} max={10} unit="px" onChange={setWidth} /></ControlRow></div>
      <div className="v2-demo"><h4>Segments</h4><ControlRow label="Align"><Segments label="Align" value={align} options={[{ value: "left", label: "Left" }, { value: "center", label: "Center" }, { value: "right", label: "Right" }]} onChange={setAlign} /></ControlRow></div>
      <div className="v2-demo"><h4>Switch</h4><ControlRow label="Shadow"><Switch label="Shadow" checked={shadow} onChange={setShadow} /></ControlRow></div>
      <div className="v2-demo"><h4>Nine-point pad</h4><ControlRow label="Anchor"><NinePointPad label="Anchor" value={anchor} onChange={setAnchor} /></ControlRow></div>
      <div className="v2-demo"><h4>Free-place pad</h4><ControlRow label="Position"><FreePlacePad label="Position" value={point} onChange={setPoint} /></ControlRow></div>
      <div className="v2-demo"><h4>Four-side inset</h4><ControlRow label="Inset"><InsetSides label="Inset" value={insets} onChange={setInsets} /></ControlRow></div>
      <div className="v2-demo"><h4>Asset thumbnail</h4><ControlRow label="Frame"><AssetThumb label="Frame" name={asset} onOpen={() => setAsset("frame-open.png")} onDrop={(dt) => { const f = dt.files?.[0]?.name; if (f) setAsset(f); }} /></ControlRow></div>
      <div className="v2-demo"><h4>Time slider</h4><ControlRow label="Duration" changed={time !== 0.4} onReset={() => setTime(0.4)}><TimeSlider label="Duration" value={time} max={2} onChange={setTime} /></ControlRow></div>
      <div className="v2-demo"><h4>Pace curves</h4><ControlRow label="Motion"><PaceCurves label="Motion" value={pace} onChange={setPace} /></ControlRow></div>
      <div className="v2-demo" style={{ gridColumn: "1 / -1", maxWidth: 420 }}><h4>Fixed hint line</h4><HintLine hint={hint} /></div>
    </div>
  );
}
