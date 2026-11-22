import { useState } from "react";
import ConfirmModal from "@/shared/components/ui/ConfirmModal";

type RoundCountedToggleProps = {
  counted: boolean;
  songTitle: string;
  onConfirm: (counted: boolean) => Promise<void>;
};

export default function RoundCountedToggle({ counted, songTitle, onConfirm }: RoundCountedToggleProps) {
  const [open, setOpen] = useState(false);
  const next = !counted;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={counted ? "Make this song a warm-up" : "Count this song for points"}
        className={`shrink-0 rounded border px-1 text-[9px] font-bold uppercase tracking-wider transition-colors hover:bg-ui-selected ${
          counted ? "border-ui-border text-ui-text-mute" : "border-dashed border-ui-text-mute text-ui-text-soft"
        }`}
      >
        {counted ? "W-up" : "Count"}
      </button>
      <ConfirmModal
        open={open}
        onClose={() => setOpen(false)}
        title={next ? `Count "${songTitle}" for points?` : `Make "${songTitle}" a warm-up?`}
        confirmText={next ? "Count it" : "Make it a warm-up"}
        confirmTone="primary"
        onConfirm={() => onConfirm(next)}
        failureFallback="Whether the song counts could not be changed."
      >
        The points of this match will be recalculated and its tiebreaks invalidated.
      </ConfirmModal>
    </>
  );
}
