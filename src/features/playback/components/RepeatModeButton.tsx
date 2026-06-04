import type { MouseEvent } from "react";
import { LoaderCircle, Repeat2 } from "lucide-react";
import type { RepeatMode } from "../../../domain/models";

type InfiniteAvailability = "idle" | "analyzing" | "ready" | "unavailable";

interface RepeatModeButtonProps {
  infiniteAvailability: InfiniteAvailability;
  mode: RepeatMode;
  onPress: (event: MouseEvent<HTMLButtonElement>) => void;
}

const labelByMode: Record<RepeatMode, string> = {
  all: "Loop album",
  infinite: "Infinite loop",
  off: "Repeat off",
  one: "Loop track",
};

export const RepeatModeButton = ({ infiniteAvailability, mode, onPress }: RepeatModeButtonProps) => {
  const isActive = mode !== "off";
  const isInfinite = mode === "infinite";
  const isAnalyzing = isInfinite && infiniteAvailability === "analyzing";
  const showUnavailableState = isInfinite && infiniteAvailability === "unavailable";
  const badgeLabel = mode === "one" ? "1" : mode === "infinite" ? "∞" : null;

  return (
    <button
      aria-label={labelByMode[mode]}
      className={`repeat-pill ${isActive ? "repeat-pill-active" : ""} ${showUnavailableState ? "repeat-pill-unavailable" : ""}`}
      title={labelByMode[mode]}
      type="button"
      onClick={onPress}
    >
      <span className="repeat-pill-icon" aria-hidden="true">
        <Repeat2 size={18} />
      </span>
      <span className="repeat-pill-visually-hidden">{labelByMode[mode]}</span>
      {mode === "all" ? <span className="repeat-pill-led" aria-hidden="true" /> : null}
      {badgeLabel ? <span className="repeat-pill-badge">{badgeLabel}</span> : null}
      {isAnalyzing ? (
        <span className="repeat-pill-corner" aria-hidden="true">
          <LoaderCircle className="repeat-pill-spinner" size={10} />
        </span>
      ) : null}
    </button>
  );
};
