// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { GraphNodeFieldControl } from "./graph-node-field";
import { GraphProviderModelCatalogProvider } from "./hooks/use-graph-provider-model-catalog";
import type { GraphNodeDefinition } from "./types";

const promptDefinition: GraphNodeDefinition = {
  type: "prompt.llm",
  title: "LLM Prompt",
  description: "LLM prompt node",
  category: "Prompt",
  source: { kind: "external_llm" },
  execution: {},
  limits: {},
  ui: {},
  ports: { inputs: [], outputs: [] },
  fields: [
    {
      id: "provider",
      label: "Provider",
      type: "select",
      default: "studio_default",
      options: [
        { label: "Prompt Enhance default model", value: "studio_default" },
        { label: "Codex Local", value: "codex_local" },
        { label: "OpenRouter", value: "openrouter" },
      ],
    },
    {
      id: "model_id",
      label: "Model",
      type: "provider_model_picker",
      visible_if: { field: "provider", not_equals: "studio_default" },
    },
  ],
};

function renderWithCatalog(
  control: ReactNode,
  overrides?: { refreshProviderCatalog?: ReturnType<typeof vi.fn> },
) {
  const refreshProviderCatalog =
    overrides?.refreshProviderCatalog ?? vi.fn().mockResolvedValue(undefined);
  render(
    <GraphProviderModelCatalogProvider
      value={{
        catalogs: {
          codex_local: {
            status: "ready",
            availableModels: [
              {
                id: "gpt-5.4",
                label: "GPT-5.4",
                provider: "codex_local",
                supports_images: true,
                input_modalities: ["text", "image"],
              },
              {
                id: "gpt-5.5",
                label: "GPT-5.5",
                provider: "codex_local",
                supports_images: true,
                input_modalities: ["text", "image"],
              },
            ],
            credentialSource: "codex_local_login",
            error: null,
            fetchedAt: Date.now(),
          },
          openrouter: {
            status: "ready",
            availableModels: Array.from({ length: 14 }, (_, index) => ({
              id: `openrouter/model-${index + 1}`,
              label: `OpenRouter Model ${index + 1}`,
              provider: "openrouter",
              supports_images: index % 2 === 0,
              input_modalities: index % 2 === 0 ? ["text", "image"] : ["text"],
            })),
            credentialSource: "stored",
            error: null,
            fetchedAt: Date.now(),
          },
        },
        readiness: {
          codex_local: { configured: true, ready: true },
          openrouter: { configured: true, ready: true },
          local_openai: { configured: false, ready: false },
        },
        refreshProviderCatalog,
      }}
    >
      {control}
    </GraphProviderModelCatalogProvider>,
  );
  return { refreshProviderCatalog };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("GraphNodeFieldControl", () => {
  it("renders the provider-backed model picker and persists selected capability metadata", () => {
    const onFieldChange = vi.fn();
    const onSetFields = vi.fn();

    renderWithCatalog(
      <GraphNodeFieldControl
        nodeId="node-1"
        definition={promptDefinition}
        nodeFields={{ provider: "codex_local" }}
        field={promptDefinition.fields[1]}
        value="gpt-5.4"
        onFieldChange={onFieldChange}
        onSetFields={onSetFields}
      />,
    );

    const select = screen.getByRole("combobox");
    expect((select as HTMLSelectElement).value).toBe("gpt-5.4");
    expect(
      screen.getByText("Selected model accepts text and image input."),
    ).toBeTruthy();

    fireEvent.change(select, { target: { value: "gpt-5.5" } });

    expect(onSetFields).toHaveBeenCalledWith(
      "node-1",
      expect.objectContaining({
        model_id: "gpt-5.5",
        provider_model_label: "GPT-5.5",
        provider_supports_images: true,
        provider_capabilities_json: expect.objectContaining({
          model_id: "gpt-5.5",
          supports_images: true,
          input_modalities: ["text", "image"],
        }),
      }),
    );
  });

  it("renders a fallback option for saved models missing from the current catalog", () => {
    renderWithCatalog(
      <GraphNodeFieldControl
        nodeId="node-1"
        definition={promptDefinition}
        nodeFields={{
          provider: "codex_local",
          provider_model_label: "Legacy Vision",
          provider_supports_images: true,
        }}
        field={promptDefinition.fields[1]}
        value="legacy/vision-model"
        onFieldChange={vi.fn()}
        onSetFields={vi.fn()}
      />,
    );

    expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe(
      "legacy/vision-model",
    );
    expect(screen.getByRole("option", { name: "Legacy Vision" })).toBeTruthy();
    expect(
      screen.getByText(
        "Saved model is not in the current provider catalog. Refresh to confirm it still exists.",
      ),
    ).toBeTruthy();
  });

  it("does not reuse a stale fallback label from another provider", () => {
    renderWithCatalog(
      <GraphNodeFieldControl
        nodeId="node-1"
        definition={promptDefinition}
        nodeFields={{
          provider: "codex_local",
          provider_model_label: "Qwen 3.6",
          provider_supports_images: true,
          provider_capabilities_json: {
            provider: "openrouter",
            model_id: "qwen/qwen3.6",
            model_label: "Qwen 3.6",
          },
        }}
        field={promptDefinition.fields[1]}
        value="qwen/qwen3.6"
        onFieldChange={vi.fn()}
        onSetFields={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("option", { name: "Saved model (qwen/qwen3.6)" }),
    ).toBeTruthy();
  });

  it("clears stale model metadata when the provider changes", () => {
    const onSetFields = vi.fn();

    renderWithCatalog(
      <GraphNodeFieldControl
        nodeId="node-1"
        definition={promptDefinition}
        nodeFields={{
          provider: "codex_local",
          model_id: "gpt-5.4",
          provider_model_label: "GPT-5.4",
          provider_supports_images: true,
          provider_capabilities_json: {
            supports_images: true,
            input_modalities: ["text", "image"],
          },
        }}
        field={promptDefinition.fields[0]}
        value="codex_local"
        onFieldChange={vi.fn()}
        onSetFields={onSetFields}
      />,
    );

    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "openrouter" },
    });

    expect(onSetFields).toHaveBeenCalledWith("node-1", {
      provider: "openrouter",
      model_id: "",
      provider_model_label: "",
      provider_supports_images: null,
      provider_capabilities_json: {},
    });
  });

  it("offers search and refresh affordances for large provider catalogs", () => {
    const refreshProviderCatalog = vi.fn().mockResolvedValue(undefined);

    renderWithCatalog(
      <GraphNodeFieldControl
        nodeId="node-1"
        definition={promptDefinition}
        nodeFields={{ provider: "openrouter" }}
        field={promptDefinition.fields[1]}
        value=""
        onFieldChange={vi.fn()}
        onSetFields={vi.fn()}
      />,
      { refreshProviderCatalog },
    );

    fireEvent.change(screen.getByPlaceholderText("Search OpenRouter models"), {
      target: { value: "Model 12" },
    });
    expect(
      screen.getByRole("option", { name: "OpenRouter Model 12" }),
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "Refresh OpenRouter models" }),
    );
    expect(refreshProviderCatalog).toHaveBeenCalledWith("openrouter", {
      announce: true,
    });
  });

  it("disables unready providers and explains the setup handoff", () => {
    renderWithCatalog(
      <GraphNodeFieldControl
        nodeId="node-1"
        definition={promptDefinition}
        nodeFields={{ provider: "studio_default" }}
        field={{
          ...promptDefinition.fields[0],
          options: [
            { label: "Prompt Enhance default model", value: "studio_default" },
            { label: "Local OpenAI", value: "local_openai" },
          ],
        }}
        value="studio_default"
        onFieldChange={vi.fn()}
        onSetFields={vi.fn()}
      />,
    );

    const option = screen.getByRole("option", {
      name: "Local OpenAI (Not set up)",
    }) as HTMLOptionElement;
    expect(option.disabled).toBe(true);
  });

  it("stores numeric range model fields as numbers", () => {
    const onFieldChange = vi.fn();

    renderWithCatalog(
      <GraphNodeFieldControl
        nodeId="music-node"
        definition={{
          type: "model.kie.suno_generate_music",
          title: "Suno Music",
          description: "Music model",
          category: "Models/Audio",
          source: { kind: "kie_model" },
          execution: {},
          limits: {},
          ui: {},
          ports: { inputs: [], outputs: [] },
          fields: [],
        }}
        nodeFields={{}}
        field={{
          id: "style_weight",
          label: "Style Weight",
          type: "number_range",
          default: 0.65,
          min: 0,
          max: 1,
        }}
        value={0.65}
        onFieldChange={onFieldChange}
        onSetFields={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByRole("spinbutton"), {
      target: { value: "0.8" },
    });
    expect(onFieldChange).toHaveBeenCalledWith(
      "music-node",
      "style_weight",
      0.8,
    );
  });

  it("uses a compact searchable picker for large saved preset lists", () => {
    const onFieldChange = vi.fn();
    const options = Array.from({ length: 45 }, (_, index) => ({
      label: `Preset ${index + 1}`,
      value: `preset-${index + 1}`,
    }));
    const presetCatalog = options.map((option, index) => ({
      preset_id: option.value,
      key: option.value,
      label: option.label,
      default_model_key: "gpt-image-2",
      text_fields:
        index === 41
          ? [{ key: "title", label: "Title", default_value: "Example title" }]
          : [],
    }));
    const presetDefinition: GraphNodeDefinition = {
      type: "preset.render",
      title: "Media Preset",
      category: "Preset",
      fields: [
        {
          id: "preset_id",
          label: "Media Preset",
          type: "preset_picker",
          options,
        },
      ],
      ports: { inputs: [], outputs: [] },
      source: { preset_catalog: presetCatalog },
    };

    render(
      <GraphNodeFieldControl
        nodeId="preset-node"
        definition={presetDefinition}
        nodeFields={{ preset_id: "" }}
        field={presetDefinition.fields[0]}
        value=""
        onFieldChange={onFieldChange}
        onSetFields={vi.fn()}
      />,
    );

    expect(screen.queryByRole("combobox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Select preset/i }));
    expect(
      screen.getByRole("listbox", { name: "Media Preset options" }),
    ).toBeTruthy();
    expect(onFieldChange).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Search Media Preset"), {
      target: { value: "Preset 42" },
    });
    fireEvent.click(screen.getByRole("option", { name: "Preset 42" }));

    expect(onFieldChange).toHaveBeenCalledWith(
      "preset-node",
      "preset_id",
      "preset-42",
    );
    expect(onFieldChange).toHaveBeenCalledWith(
      "preset-node",
      "preset_model_key",
      "gpt-image-2",
    );
    expect(onFieldChange).toHaveBeenCalledWith(
      "preset-node",
      "text__title",
      "Example title",
    );
  });

  it("hydrates exact preset detail before selecting a lazy Media Preset node option", async () => {
    const onSetFields = vi.fn();
    const presetDefinition: GraphNodeDefinition = {
      type: "preset.render",
      title: "Media Preset",
      category: "Preset",
      fields: [
        {
          id: "preset_id",
          label: "Media Preset",
          type: "preset_picker",
        },
      ],
      ports: { inputs: [], outputs: [] },
      source: { lazy_catalog: true },
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/control/media-presets/preset-full")) {
        return new Response(
          JSON.stringify({
            ok: true,
            preset: {
              preset_id: "preset-full",
              key: "preset-full",
              label: "Full Preset",
              model_key: "gpt-image-2",
              applies_to_models: ["gpt-image-2"],
              input_schema_json: [
                {
                  key: "title",
                  label: "Title",
                  default_value: "Hydrated title",
                },
              ],
              input_slots_json: [
                { key: "reference", label: "Reference", required: true },
              ],
            },
          }),
        );
      }
      return new Response(
        JSON.stringify({
          ok: true,
          presets: [
            {
              preset_id: "preset-full",
              key: "preset-full",
              label: "Full Preset",
              applies_to_models: ["gpt-image-2"],
              input_schema_count: 1,
              input_slots_count: 1,
            },
          ],
        }),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <GraphNodeFieldControl
        nodeId="preset-node"
        definition={presetDefinition}
        nodeFields={{ preset_id: "" }}
        field={presetDefinition.fields[0]}
        value=""
        onFieldChange={vi.fn()}
        onSetFields={onSetFields}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Select preset/i }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/control/media-presets?limit=40&status=active&view=summary",
      ),
    );
    fireEvent.click(await screen.findByRole("option", { name: "Full Preset" }));

    await waitFor(() =>
      expect(onSetFields).toHaveBeenCalledWith(
        "preset-node",
        expect.objectContaining({
          preset_id: "preset-full",
          preset_model_key: "gpt-image-2",
          text__title: "Hydrated title",
          __preset_catalog_item_json: expect.objectContaining({
            preset_id: "preset-full",
            text_fields: [
              expect.objectContaining({
                key: "title",
                default_value: "Hydrated title",
              }),
            ],
            image_slots: [
              expect.objectContaining({ key: "reference", required: true }),
            ],
          }),
        }),
      ),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/control/media-presets/preset-full",
    );
  });

  it("renders Markdown note fields as a safe preview after editing", () => {
    const noteDefinition: GraphNodeDefinition = {
      type: "utility.note",
      title: "Note",
      description: "Canvas note",
      category: "Utility",
      source: { kind: "system" },
      execution: {},
      limits: {},
      ui: { markdown_preview_field: "body" },
      ports: { inputs: [], outputs: [] },
      fields: [
        {
          id: "body",
          label: "Note",
          type: "textarea",
          default: "",
          placeholder: "Write notes in Markdown...",
        },
      ],
    };

    render(
      <GraphNodeFieldControl
        nodeId="note-1"
        definition={noteDefinition}
        nodeFields={{
          body: "## Shot plan\n\n- Use **Codex**\n- Save `final.png`\n\n<script>alert(1)</script>",
        }}
        field={noteDefinition.fields[0]}
        value={
          "## Shot plan\n\n- Use **Codex**\n- Save `final.png`\n\n<script>alert(1)</script>"
        }
        onFieldChange={vi.fn()}
        onSetFields={vi.fn()}
      />,
    );

    expect(screen.getByRole("heading", { name: "Shot plan" })).toBeTruthy();
    expect(screen.getByText("Codex")).toBeTruthy();
    expect(screen.getByText("final.png")).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Note" })).toBeTruthy();
    expect(document.querySelector("script")).toBeNull();

    fireEvent.click(screen.getByRole("textbox", { name: "Note" }));
    expect(
      (screen.getByRole("textbox", { name: "Note" }) as HTMLTextAreaElement)
        .value,
    ).toBe(
      "## Shot plan\n\n- Use **Codex**\n- Save `final.png`\n\n<script>alert(1)</script>",
    );
  });

  it("keeps Markdown links clickable without switching the note into edit mode", () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    const noteDefinition: GraphNodeDefinition = {
      type: "utility.note",
      title: "Note",
      description: "Canvas note",
      category: "Utility",
      source: { kind: "system" },
      execution: {},
      limits: {},
      ui: { markdown_preview_field: "body" },
      ports: { inputs: [], outputs: [] },
      fields: [
        {
          id: "body",
          label: "Note",
          type: "textarea",
          default: "",
          placeholder: "Write notes in Markdown...",
        },
      ],
    };

    render(
      <GraphNodeFieldControl
        nodeId="note-1"
        definition={noteDefinition}
        nodeFields={{ body: "[Model docs](https://docs.example.test/model)" }}
        field={noteDefinition.fields[0]}
        value={"[Model docs](https://docs.example.test/model)"}
        onFieldChange={vi.fn()}
        onSetFields={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("link", { name: "Model docs" }));

    expect(openSpy).toHaveBeenCalledWith(
      "https://docs.example.test/model",
      "_blank",
      "noopener,noreferrer",
    );
    expect(screen.getByRole("link", { name: "Model docs" })).toBeTruthy();
    expect(document.querySelector("textarea")).toBeNull();
    openSpy.mockRestore();
  });

  it("preserves the cursor when editing Markdown note text in the middle", () => {
    const noteDefinition: GraphNodeDefinition = {
      type: "utility.note",
      title: "Note",
      description: "Canvas note",
      category: "Utility",
      source: { kind: "system" },
      execution: {},
      limits: {},
      ui: { markdown_preview_field: "body" },
      ports: { inputs: [], outputs: [] },
      fields: [
        {
          id: "body",
          label: "Note",
          type: "textarea",
          default: "",
          placeholder: "Write notes in Markdown...",
        },
      ],
    };
    const onFieldChange = vi.fn();
    const original = "First line\nSecond line\nThird line";
    const next = "First edited line\nSecond line\nThird line";
    const { rerender } = render(
      <GraphNodeFieldControl
        nodeId="note-1"
        definition={noteDefinition}
        nodeFields={{ body: original }}
        field={noteDefinition.fields[0]}
        value={original}
        onFieldChange={onFieldChange}
        onSetFields={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("textbox", { name: "Note" }));
    const textarea = screen.getByRole("textbox", {
      name: "Note",
    }) as HTMLTextAreaElement;
    textarea.focus();
    textarea.setSelectionRange("First edited".length, "First edited".length);
    fireEvent.change(textarea, {
      target: {
        value: next,
        selectionStart: "First edited".length,
        selectionEnd: "First edited".length,
      },
    });

    expect(onFieldChange).toHaveBeenCalledWith("note-1", "body", next);

    rerender(
      <GraphNodeFieldControl
        nodeId="note-1"
        definition={noteDefinition}
        nodeFields={{ body: next }}
        field={noteDefinition.fields[0]}
        value={next}
        onFieldChange={onFieldChange}
        onSetFields={vi.fn()}
      />,
    );

    const updatedTextarea = screen.getByRole("textbox", {
      name: "Note",
    }) as HTMLTextAreaElement;
    expect(updatedTextarea.selectionStart).toBe("First edited".length);
    expect(updatedTextarea.selectionEnd).toBe("First edited".length);
  });
});


it("filters HappyWan Prime cinema ratios below 4K and MOV at 4K", () => {
  const definition = { ...promptDefinition, type: "model.kie.happywan_prime", source: { model_key: "happywan-prime" } };
  const onFieldChange = vi.fn();
  const { rerender } = render(<GraphNodeFieldControl nodeId="video" definition={definition} nodeFields={{ resolution: "720P" }}
    field={{ id: "aspect_ratio", label: "Aspect Ratio", type: "select", options: ["adaptive", "16:9", "UHD", "DCI"] }} value="adaptive" onFieldChange={onFieldChange} />);
  expect(screen.queryByRole("option", { name: "UHD" })).toBeNull();
  expect(screen.queryByRole("option", { name: "DCI" })).toBeNull();
  rerender(<GraphNodeFieldControl nodeId="video" definition={definition} nodeFields={{ resolution: "4K" }}
    field={{ id: "output_format", label: "Format", type: "select", options: ["mp4", "mov"] }} value="mp4" onFieldChange={onFieldChange} />);
  expect(screen.queryByRole("option", { name: "mov" })).toBeNull();
  expect(screen.getByRole("option", { name: "mp4" })).toBeTruthy();
});
