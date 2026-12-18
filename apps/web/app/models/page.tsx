// Copyright (c) 2026 Gateway. Noncommercial use. See repository LICENSE and ADDITIONAL_TERMS.md.
import { MediaModelsConsole } from "@/components/media-models-console";
import { StudioAdminShell } from "@/components/studio-admin-shell";
import { getMediaDashboardSnapshot } from "@/lib/control-api";

export default async function MediaModelsPage({
  searchParams,
}: {
  searchParams?: Promise<{ model?: string; project?: string }>;
}) {
  const snapshot = await getMediaDashboardSnapshot();
  const resolvedSearchParams = (await searchParams) ?? {};

  return (
    <StudioAdminShell
      section="models"
      currentProjectId={resolvedSearchParams.project ?? null}
      eyebrow="Studio Admin"
      title="Models"
      description="Choose a Studio model, then manage everything tied to that model in one place: capabilities, output limits, and prompt helper instructions."
    >
      <MediaModelsConsole
        models={snapshot.models.data?.models ?? []}
        presets={snapshot.presets.data?.presets ?? []}
        enhancementConfigs={snapshot.enhancementConfigs.data?.configs ?? []}
        queueSettings={snapshot.queueSettings.data?.settings ?? null}
        queuePolicies={snapshot.queuePolicies.data?.policies ?? []}
        initialSelectedModelKey={resolvedSearchParams.model}
        sections={{
          queue: false,
          modelHelper: true,
          studioSettings: false,
          modelPanel: true,
          presets: false,
        }}
      />
    </StudioAdminShell>
  );
}
