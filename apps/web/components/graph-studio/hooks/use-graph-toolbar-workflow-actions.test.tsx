// @vitest-environment jsdom

import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { GraphWorkflowPayload, GraphWorkflowRecord } from "../types";
import { graphWorkflowSnapshotSignature } from "../utils/graph-tabs";
import { useGraphToolbarWorkflowActions } from "./use-graph-toolbar-workflow-actions";

function record(
  workflowId: string,
  name: string,
  updatedAt = "2026-06-10T02:00:00.000Z",
): GraphWorkflowRecord {
  return { workflow_id: workflowId, name, updated_at: updatedAt };
}

function workflow(
  workflowId: string | null,
  name: string,
): GraphWorkflowPayload {
  return {
    schema_version: 1,
    workflow_id: workflowId,
    name,
    nodes: [],
    edges: [],
    metadata: { created_by: "test" },
  };
}

function setup(
  overrides: Partial<Parameters<typeof useGraphToolbarWorkflowActions>[0]> = {},
) {
  const updateTab = vi.fn();
  const setWorkflowUpdatedAt = vi.fn();
  const closeWorkflowMenu = vi.fn();
  const workflowFromCanvas = vi.fn(
    (workflowId: string | null, workflowName: string) =>
      workflow(workflowId, workflowName),
  );
  const params: Parameters<typeof useGraphToolbarWorkflowActions>[0] = {
    appendConsole: vi.fn(),
    setRenameDialogOpen: vi.fn(),
    activeTabId: "tab-1",
    tabs: [
      {
        tab_id: "tab-1",
        workflow_id: "workflow-1",
        workflow_name: "Saved workflow",
        workflow_json: workflow("workflow-1", "Saved workflow"),
        dirty: false,
      },
    ],
    setWorkflowId: vi.fn(),
    setWorkflowName: vi.fn(),
    commitRenameWorkflow: vi.fn(async () =>
      record("workflow-1", "Renamed workflow"),
    ),
    consoleLines: ["Graph Studio ready."],
    edges: [],
    nodes: [],
    openRenameWorkflow: vi.fn(),
    renameDraft: "Renamed workflow",
    run: { run_id: "run-1", workflow_id: "workflow-1", status: "completed" },
    saveWorkflow: vi.fn(async () => record("workflow-1", "Saved workflow")),
    saveWorkflowAs: vi.fn(async () =>
      record("workflow-copy", "Saved workflow Copy"),
    ),
    setRenameDraft: vi.fn(),
    setWorkflowUpdatedAt,
    updateTab,
    workflowFromCanvas,
    workflowId: "workflow-1",
    workflowName: "Saved workflow",
    workflowUpdatedAt: "2026-06-10T01:00:00.000Z",
    closeWorkflowMenu,
    ...overrides,
  };
  return {
    ...renderHook(() => useGraphToolbarWorkflowActions(params)),
    params,
    updateTab,
    setWorkflowUpdatedAt,
    closeWorkflowMenu,
    workflowFromCanvas,
  };
}

describe("useGraphToolbarWorkflowActions", () => {
  it("updates the active tab snapshot after save", async () => {
    const { result, updateTab, setWorkflowUpdatedAt, closeWorkflowMenu } =
      setup();

    act(() => {
      result.current.onSave();
    });

    await waitFor(() => expect(updateTab).toHaveBeenCalledTimes(1));
    const savedWorkflow = workflow("workflow-1", "Saved workflow");
    expect(setWorkflowUpdatedAt).toHaveBeenCalledWith(
      "2026-06-10T02:00:00.000Z",
    );
    expect(updateTab).toHaveBeenCalledWith("tab-1", {
      workflowId: "workflow-1",
      workflowName: "Saved workflow",
      workflow: savedWorkflow,
      savedWorkflowSignature: graphWorkflowSnapshotSignature(savedWorkflow),
      workflowUpdatedAt: "2026-06-10T02:00:00.000Z",
      runId: "run-1",
      runStatus: "completed",
      consoleLines: ["Graph Studio ready."],
      dirty: false,
    });
    expect(closeWorkflowMenu).toHaveBeenCalledTimes(1);
  });

  it("uses copy fallback naming after save-as when the record has no name", async () => {
    const { result, updateTab } = setup({
      saveWorkflowAs: vi.fn(async () => ({
        workflow_id: "workflow-copy",
        name: "",
        updated_at: "2026-06-10T03:00:00.000Z",
      })),
    });

    act(() => {
      result.current.onSaveAs();
    });

    await waitFor(() => expect(updateTab).toHaveBeenCalledTimes(1));
    expect(updateTab.mock.calls[0][1]).toMatchObject({
      workflowId: "workflow-copy",
      workflowName: "Saved workflow Copy",
      workflowUpdatedAt: "2026-06-10T03:00:00.000Z",
      dirty: false,
    });
  });

  it("leaves local unsaved rename to the synchronous workspace handler", async () => {
    const { result, params, updateTab } = setup({
      workflowId: null,
      renameDraft: " Local Rename ",
    });
    act(() => {
      result.current.onCommitRename();
    });
    await waitFor(() =>
      expect(params.commitRenameWorkflow).toHaveBeenCalledTimes(1),
    );
    expect(updateTab).not.toHaveBeenCalled();
  });

  it("does not update the active tab when committing a blank rename", async () => {
    const { result, params, updateTab } = setup({
      renameDraft: "   ",
    });

    act(() => {
      result.current.onCommitRename();
    });

    expect(params.commitRenameWorkflow).not.toHaveBeenCalled();
    expect(updateTab).not.toHaveBeenCalled();
  });

  it("delegates rename opening with the current draft setter", () => {
    const openRenameWorkflow = vi.fn();
    const setRenameDraft = vi.fn();
    const { result } = setup({ openRenameWorkflow, setRenameDraft });

    act(() => {
      result.current.onOpenRename();
    });

    expect(openRenameWorkflow).toHaveBeenCalledWith(setRenameDraft);
  });
});

function deferredRecord() {
  let resolve!: (value: GraphWorkflowRecord) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<GraphWorkflowRecord>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const saveActions = [
  { action: "onSave", owner: "saveWorkflow", label: "Save" },
  { action: "onSaveAs", owner: "saveWorkflowAs", label: "Save As" },
  { action: "onCommitRename", owner: "commitRenameWorkflow", label: "Rename" },
] as const;

describe("toolbar save failures", () => {
  it.each(saveActions)(
    "reports $label failure without marking edits saved and permits retry",
    async ({ action, owner, label }) => {
      const pending = deferredRecord();
      const save = vi
        .fn()
        .mockReturnValueOnce(pending.promise)
        .mockResolvedValueOnce(record("workflow-1", "Retry saved"));
      const { result, params, updateTab, closeWorkflowMenu } = setup({
        [owner]: save,
      });
      params.tabs[0].dirty = true;
      act(() => result.current[action]());
      await act(async () => pending.reject(new Error("Server unavailable")));
      expect(params.appendConsole).toHaveBeenCalledWith(
        `${label} failed: Server unavailable`,
      );
      expect(updateTab).not.toHaveBeenCalled();
      expect(params.tabs[0].dirty).toBe(true);
      expect(params.setWorkflowId).not.toHaveBeenCalled();
      expect(params.setWorkflowName).not.toHaveBeenCalled();
      expect(params.setWorkflowUpdatedAt).not.toHaveBeenCalled();
      expect(params.setRenameDialogOpen).not.toHaveBeenCalled();
      expect(closeWorkflowMenu).not.toHaveBeenCalled();
      act(() => result.current[action]());
      await waitFor(() => expect(updateTab).toHaveBeenCalledTimes(1));
    },
  );

  it.each(saveActions)(
    "keeps a newer request owned when an older $label rejects",
    async ({ action, owner }) => {
      const older = deferredRecord();
      const newer = deferredRecord();
      const save = vi
        .fn()
        .mockReturnValueOnce(older.promise)
        .mockReturnValueOnce(newer.promise);
      const { result, updateTab } = setup({ [owner]: save });
      act(() => result.current[action]());
      act(() => result.current[action]());
      await act(async () => older.reject(new Error("Old request failed")));
      await act(async () => newer.resolve(record("newer", "Newer save")));
      expect(updateTab).toHaveBeenCalledTimes(1);
      expect(updateTab.mock.calls[0][1].workflowId).toBe("newer");
    },
  );

  it.each(saveActions)(
    "does not adopt an older success after a newer $label rejects",
    async ({ action, owner }) => {
      const older = deferredRecord();
      const newer = deferredRecord();
      const save = vi
        .fn()
        .mockReturnValueOnce(older.promise)
        .mockReturnValueOnce(newer.promise);
      const { result, updateTab } = setup({ [owner]: save });
      act(() => result.current[action]());
      act(() => result.current[action]());
      await act(async () => newer.reject(new Error("New request failed")));
      await act(async () => older.resolve(record("older", "Old save")));
      expect(updateTab).not.toHaveBeenCalled();
    },
  );

  it("keeps the owned save promise rejecting for callers with their own feedback", async () => {
    const { result, params, updateTab } = setup({
      saveWorkflow: vi.fn().mockRejectedValue("Offline"),
    });
    await expect(result.current.saveOwnedWorkflow()).rejects.toBe("Offline");
    expect(params.appendConsole).not.toHaveBeenCalled();
    expect(updateTab).not.toHaveBeenCalled();
  });

  it("reports a useful fallback for a non-Error rejection", async () => {
    const { result, params } = setup({
      saveWorkflow: vi.fn().mockRejectedValue(null),
    });
    act(() => result.current.onSave());
    await waitFor(() =>
      expect(params.appendConsole).toHaveBeenCalledWith(
        "Save failed: Please try again.",
      ),
    );
  });
});
