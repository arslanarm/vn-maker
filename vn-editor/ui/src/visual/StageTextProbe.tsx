import { useEffect, useState } from "react";
import { StageFonts } from "./stageFonts";
import type { StageClient } from "./stageProtocol";
import { StageTextField } from "./StageTextField";
import type { StageTextMetrics } from "./stageText";

const fonts = new StageFonts();

/** Opens the text field over the line so it can be checked in the real desktop
 * app before typing on the stage exists. Only in builds made with
 * `VN_STAGE_TEXT_PROBE=1`; what is typed is not saved. */
export default function StageTextProbe({ client, onClose }: { client: StageClient; onClose: () => void }) {
  const [metrics, setMetrics] = useState<StageTextMetrics | null>(null);
  const [frame, setFrame] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    void client.text(false).then((answer) => (answer ? setMetrics(answer) : onClose()));
    // Opened once per double click.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client]);
  return (
    <div
      className="stage-text"
      ref={(node) => { if (node && !frame) setFrame({ width: node.clientWidth, height: node.clientHeight }); }}
    >
      {metrics && frame && (
        <StageTextField client={client} fonts={fonts} metrics={metrics} text={metrics.source.replace(/\{[^}]*\}/g, "")} frame={frame} onClose={onClose} />
      )}
    </div>
  );
}
