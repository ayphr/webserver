import { useEffect, useState } from 'react';
import { STORAGE_KEYS, readJson, writeJson } from '../../lib/storage';

type StoredAnnotationPrefs = {
  visible: boolean;
  showComments: boolean;
  showAlerts: boolean;
  showEvents: boolean;
};

const DEFAULT_ANNOTATION_PREFS: StoredAnnotationPrefs = {
  visible: true,
  showComments: true,
  showAlerts: true,
  showEvents: true,
};

function loadAnnotationPrefs(): StoredAnnotationPrefs {
  const saved = readJson<Partial<StoredAnnotationPrefs>>(STORAGE_KEYS.graphAnnotationsPrefs, 'local');
  if (!saved || typeof saved !== 'object') return DEFAULT_ANNOTATION_PREFS;
  return {
    visible: typeof saved.visible === 'boolean' ? saved.visible : DEFAULT_ANNOTATION_PREFS.visible,
    showComments: typeof saved.showComments === 'boolean' ? saved.showComments : DEFAULT_ANNOTATION_PREFS.showComments,
    showAlerts: typeof saved.showAlerts === 'boolean' ? saved.showAlerts : DEFAULT_ANNOTATION_PREFS.showAlerts,
    showEvents: typeof saved.showEvents === 'boolean' ? saved.showEvents : DEFAULT_ANNOTATION_PREFS.showEvents,
  };
}

export function useGraphAnnotationsPrefs() {
  const [prefs, setPrefs] = useState<StoredAnnotationPrefs>(loadAnnotationPrefs);
  const [annotateMode, setAnnotateMode] = useState(false);

  useEffect(() => {
    writeJson(STORAGE_KEYS.graphAnnotationsPrefs, prefs, 'local');
  }, [prefs]);

  return {
    visible: prefs.visible,
    showComments: prefs.showComments,
    showAlerts: prefs.showAlerts,
    showEvents: prefs.showEvents,
    annotateMode,
    setVisibility: (next: Partial<StoredAnnotationPrefs>) =>
      setPrefs((p) => ({ ...p, ...next })),
    toggleVisible: () => setPrefs((p) => ({ ...p, visible: !p.visible })),
    toggleComments: () => setPrefs((p) => ({ ...p, showComments: !p.showComments })),
    toggleAlerts: () => setPrefs((p) => ({ ...p, showAlerts: !p.showAlerts })),
    toggleEvents: () => setPrefs((p) => ({ ...p, showEvents: !p.showEvents })),
    toggleAnnotateMode: () => {
      setPrefs((p) => (p.visible ? p : { ...p, visible: true }));
      setAnnotateMode((m) => !m);
    },
    exitAnnotateMode: () => setAnnotateMode(false),
  };
}
