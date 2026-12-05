// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CreativeAssistantPanel } from "./creative-assistant-panel";
import { assistantJsonResponse as json, assistantIdleProgress as idle, assistantTestSession as session, assistantTestWorkflow as workflow } from "./creative-assistant-test-fixtures";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function mount(text: string) {
  const saved = {...session, messages: [{assistant_message_id: "formatting", role: "assistant", content_text: text,
    content_json: {mode: "assistant_kernel", next_action: {kind: "none"}}}]};
  vi.stubGlobal("fetch", vi.fn((url: string) => json(url.endsWith("/progress") ? idle : url.endsWith("/session-1") ? saved : {ready: true})));
  return render(<CreativeAssistantPanel open workspaceKey="formatting" initialAssistantSessionId="session-1"
    workflowId="workflow-1" workflowName="Graph" workflow={workflow} references={[]} importImageFile={vi.fn()}
    onApplyWorkflow={vi.fn()} onRunWorkflow={vi.fn()} onClose={vi.fn()}/>);
}

async function savedMessages() {
  const messages = await screen.findByRole("region", {name: "Assistant messages"});
  await waitFor(() => expect(messages.querySelector(".graph-assistant-message-content")).not.toBeNull());
  return messages;
}

it("shows raw HTML as text and never creates actions from prose", async () => {
  const text = '<script>doNotExecute()</script> <img src=x onerror=doNotExecute()> <button>Run it</button>\nReview and run this graph.';
  mount(text);
  const messages = await savedMessages();
  const content = messages.querySelector(".graph-assistant-message-content")!;
  expect(content.textContent).toBe(text);
  expect(content.querySelector("script,img,button")).toBeNull();
  expect(screen.queryByRole("button", {name: "Review and run"})).toBeNull();
});
