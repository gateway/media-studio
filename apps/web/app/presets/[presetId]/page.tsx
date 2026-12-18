// Copyright (c) 2026 Gateway. Noncommercial use. See repository LICENSE and ADDITIONAL_TERMS.md.
import { notFound } from "next/navigation";

import { MediaPresetEditorScreen } from "@/components/media-preset-editor-screen";
import { StudioAdminShell } from "@/components/studio-admin-shell";
import { getControlPlaneSnapshot, getMediaPreset } from "@/lib/control-api";

export default async function EditMediaPresetPage({
  params,
  searchParams,
}: {
  params: Promise<{ presetId: string }>;
  searchParams?: Promise<{ returnTo?: string; project?: string }>;
}) {
  const resolvedParams = await params;
  const resolvedSearchParams = (await searchParams) ?? {};
  const [snapshot, presetResult] = await Promise.all([
    getControlPlaneSnapshot(),
    getMediaPreset(resolvedParams.presetId),
  ]);
  const preset = presetResult.data.preset;
  if (!preset) {
    notFound();
  }

  return (
    <StudioAdminShell
      className="studio-preset-editor-theme"
      section="presets"
      currentProjectId={resolvedSearchParams.project ?? null}
      eyebrow="Studio Admin"
      title="Edit Preset"
      description="Update preset scope, prompt structure, and inputs from the dedicated Presets admin route."
    >
      <MediaPresetEditorScreen
        models={snapshot.models.data?.models ?? []}
        presets={[preset]}
        initialPresetId={resolvedParams.presetId}
        initialModelKey={preset.model_key ?? "nano-banana-2"}
        initialReturnTo={resolvedSearchParams.returnTo ?? null}
      />
    </StudioAdminShell>
  );
}
