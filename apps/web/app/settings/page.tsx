// Copyright (c) 2026 Gateway. Noncommercial use. See repository LICENSE and ADDITIONAL_TERMS.md.
import { MediaModelsConsole } from "@/components/media-models-console";
import { SettingsSectionTabs } from "@/components/settings/settings-section-tabs";
import { StudioAdminShell } from "@/components/studio-admin-shell";
import { StudioDebugSettings } from "@/components/studio-debug-settings";
import { adminSectionStackClassName } from "@/components/admin-theme";
import { getGeneralSettingsSnapshot } from "@/lib/control-api";

export default async function StudioSettingsPage({
  searchParams,
}: {
  searchParams?: Promise<{ project?: string }>;
}) {
  const resolvedSearchParams = (await searchParams) ?? {};
  const snapshot = await getGeneralSettingsSnapshot();
  const currentProjectId = resolvedSearchParams.project ?? null;

  return (
    <StudioAdminShell
      section="settings"
      currentProjectId={currentProjectId}
      eyebrow="Studio Admin"
      title="Settings"
      description="Manage the Studio runtime, queue behavior, output path, and system-level controls. AI provider setup now lives under its own settings section."
    >
      <div className={adminSectionStackClassName}>
        <SettingsSectionTabs activeTab="general" currentProjectId={currentProjectId} />
      </div>
      <MediaModelsConsole
        models={snapshot.models.data?.models ?? []}
        queueSettings={snapshot.queueSettings.data?.settings ?? null}
        queuePolicies={snapshot.queuePolicies.data?.policies ?? []}
        settingsAside={<StudioDebugSettings key="studio-debug-settings" />}
        sections={{
          queue: true,
          modelHelper: false,
          studioSettings: true,
          modelPanel: false,
          presets: false,
        }}
      />
    </StudioAdminShell>
  );
}
