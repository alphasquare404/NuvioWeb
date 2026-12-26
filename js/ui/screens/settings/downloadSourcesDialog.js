import { renderAutoplaySources, bindAutoplaySources } from "./autoplaySourcesDialog.js";
import {
  downloadSourceDialogSettings,
  mapDownloadSourceDialogChanges
} from "../../../core/offline/downloadSourcePolicy.js";

// Reuse the Auto-play source editor, but read and write the download policy
// fields so the two features stay independently configurable.
export function renderDownloadSources(sources, settings, t) {
  return renderAutoplaySources(sources, downloadSourceDialogSettings(settings), t);
}

export function bindDownloadSources(slot, { read, save }) {
  return bindAutoplaySources(slot, {
    read: () => downloadSourceDialogSettings(read()),
    save: (changes) => save(mapDownloadSourceDialogChanges(changes))
  });
}
