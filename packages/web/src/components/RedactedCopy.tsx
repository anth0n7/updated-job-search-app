import type { Resume } from "@ardua/shared";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// A Resume as any AI sees it.
export function RedactedCopyDialog({ resume, onClose }: { resume: Resume; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Your Resume, redacted</DialogTitle>
          <DialogDescription>
            This is the copy AI sees. We remove contact details we can detect, so some may be left.
          </DialogDescription>
        </DialogHeader>
        <div
          tabIndex={0}
          role="region"
          aria-label="Redacted copy"
          className="max-h-[60vh] overflow-y-auto rounded-lg border border-border bg-muted/40 p-3 text-[12.5px] whitespace-pre-wrap"
        >
          {resume.redactedText}
        </div>
      </DialogContent>
    </Dialog>
  );
}
