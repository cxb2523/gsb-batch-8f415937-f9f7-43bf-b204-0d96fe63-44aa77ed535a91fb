import type { CropRect } from "#lib/tauri/bindings.ts";

export interface CropRequest {
  title: string;
  src: string;
  initial: CropRect | null;
  onApply: (crop: CropRect | null) => void;
}

class CropDialogState {
  current = $state<CropRequest>();

  open(req: CropRequest) {
    this.current = req;
  }

  close() {
    this.current = undefined;
  }
}

export const cropDialog = new CropDialogState();
