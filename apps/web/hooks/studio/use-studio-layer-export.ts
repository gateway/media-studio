import { cutoutSelectorIssue } from "@/lib/studio-layer-guidance";
import { useEffect, useRef, useState } from "react";
import type { LoadedLayerStack } from "./use-studio-layer-images";
import type { StudioLayerComposerAction } from "./use-studio-layer-composer";
import { buildLayerGuidance, type EditorGuidancePolicy } from "./use-studio-layer-guidance";
import type { GuidanceMode } from "@/lib/studio-image-guidance";
import { saveStudioImageGuidance } from "@/lib/studio-image-guidance-storage";
import { exportLayerStack, layerExportKey } from "@/lib/studio-layer-export";
import { registerGuidanceOriginal as saveLibraryImage } from "@/lib/studio-image-guidance-storage";
import type { StackLayer } from "@/lib/studio-layer-stack";
import type { MediaReference } from "@/lib/types";

export function useStudioLayerExport({
  layers,
  initial,
  images,
  composer,
  onClose,
  extraDirty = false,
  guidance,
  prompt,
}: {
  layers: StackLayer[];
  initial: StackLayer[];
  images: LoadedLayerStack | null;
  composer?: StudioLayerComposerAction;
  onClose: () => void;
  extraDirty?: boolean;
  guidance?: { mode: GuidanceMode; policy?: EditorGuidancePolicy };
  prompt?: string;
}) {
  const key = layerExportKey(layers);
  const guidanceRestriction = composerGuidanceIssue(layers, guidance);
  const [saved, setSaved] = useState<{
    key: string;
    reference: MediaReference;
  } | null>(null);
  const [busy, setBusy] = useState<"save" | "composer" | null>(null);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState<"close" | "composer" | null>(
    null,
  );
  const running = useRef(false);
  const latestComposer = useRef(composer);
  latestComposer.current = composer;
  const dirty = extraDirty || key !== layerExportKey(initial) && key !== saved?.key;
  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function reportFailure(failure: unknown) {
    setError(
      failure instanceof Error
        ? failure.message
        : "Could not save the image. Your changes are still here. Try again.",
    );
  }
  function start(action: "save" | "composer", approved = false) {
    run(action, approved).catch(reportFailure);
  }
  async function stage(reference: MediaReference, approved: boolean) {
    const intake = latestComposer.current;
    if (!intake)
      throw new Error(
        "Composer is unavailable. Your copy is saved in the library.",
      );
    if (intake.replacesDraft && !approved) {
      setConfirmation("composer");
      return;
    }
    const attached = await layoutGuidance(layers, images, guidance, reference);
    if (attached) await saveStudioImageGuidance(`reference:${reference.reference_id}`, attached);
    if (attached || prompt) intake.onStage(reference, Boolean(attached), prompt);
    else intake.onStage(reference);
  }
  async function run(action: "save" | "composer", approved: boolean) {
    if (!images || running.current) return;
    if (!canSaveLayout(action, layers, key, saved)) return;
    running.current = true;
    setBusy(action);
    setError("");
    try {
      if (action === "composer" && guidanceRestriction) throw new Error(guidanceRestriction);
      const reference = await saveLayout(layers, images, key, saved);
      setSaved({ key, reference });
      if (action === "composer") await stage(reference, approved);
    } catch (failure) {
      reportFailure(failure);
    } finally {
      running.current = false;
      setBusy(null);
    }
  }
  function useInComposer() {
    if (running.current || composer?.unavailableReason || !composer) return;
    if (composer.replacesDraft) setConfirmation("composer");
    else start("composer");
  }
  function close() {
    if (running.current) return;
    if (dirty) setConfirmation("close");
    else onClose();
  }
  function confirm() {
    const action = confirmation;
    setConfirmation(null);
    if (action === "close") onClose();
    if (action === "composer") start("composer", true);
  }
  return {
    guidanceRestriction,
    composerLabel: composer?.modelLabel ?? "the selected model",
    busy,
    error,
    confirmation,
    close,
    confirm,
    cancel: () => setConfirmation(null),
    save: () => start("save"),
    useInComposer,
    saved: saved?.key === key,
  };
}

type SavedLayout = { key: string; reference: MediaReference } | null;
function canSaveLayout(
  action: "save" | "composer",
  layers: StackLayer[],
  key: string,
  saved: SavedLayout,
) {
  if (!layers.some((layer) => layer.visible)) return false;
  return action !== "save" || saved?.key !== key;
}
async function saveLayout(
  layers: StackLayer[],
  images: LoadedLayerStack,
  key: string,
  saved: SavedLayout,
) {
  if (saved?.key === key) return saved.reference;
  return saveLibraryImage(
    new File(
      [await exportLayerStack(layers, images)],
      "Layer arrangement.png",
      { type: "image/png" },
    ),
  );
}

function canStageGuidance({ mode, policy }: { mode: GuidanceMode; policy?: EditorGuidancePolicy }) {
  if (!policy) return false;
  return mode === "mask" ? policy.canMask && !policy.restriction : policy.canMarkup && !policy.markupRestriction;
}

async function layoutGuidance(layers: StackLayer[], images: LoadedLayerStack | null, guidance: { mode: GuidanceMode; policy?: EditorGuidancePolicy } | undefined, reference: MediaReference) {
  if (!images || !guidance || !canStageGuidance(guidance)) return null;
  return buildLayerGuidance(layers, images, guidance.mode, `reference:${reference.reference_id}`, guidance.policy);
}

function composerGuidanceIssue(layers: StackLayer[], guidance?: { mode: GuidanceMode; policy?: EditorGuidancePolicy }) {
  if (guidance?.mode === "markup" && guidance.policy?.markupRestriction) return guidance.policy.markupRestriction;
  return guidance ? cutoutSelectorIssue(layers, guidance.mode, guidance.policy?.selector) : null;
}
