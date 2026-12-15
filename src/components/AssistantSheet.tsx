import React from "react";
import { ProductMap } from "../types";
import { AssistantChatCore, AssistantContext } from "./AssistantChatCore";
import { BottomSheet } from "./BottomSheet";

interface AssistantSheetProps {
  open: boolean;
  onClose: () => void;
  context: AssistantContext;
  queuedQuestion: string | null;
  onQueuedQuestionConsumed: () => void;
  onNotify?: (text: string, tone?: "success" | "error" | "info") => void;
  customProducts?: ProductMap;
}

export function AssistantSheet({
  open,
  onClose,
  context,
  queuedQuestion,
  onQueuedQuestionConsumed,
  onNotify,
  customProducts,
}: AssistantSheetProps) {
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="EtiketRehberi Asistan"
      resizable
      allowBackgroundScroll
    >
      <div className="-mx-5 -my-3 flex-1 min-h-0 flex flex-col">
        <AssistantChatCore
          context={context}
          queuedQuestion={queuedQuestion}
          onQueuedQuestionConsumed={onQueuedQuestionConsumed}
          onNotify={onNotify}
          customProducts={customProducts}
          fillParent
        />
      </div>
    </BottomSheet>
  );
}
