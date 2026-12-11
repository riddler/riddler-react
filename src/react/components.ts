// The React DOM binding's default components: one unstyled component per
// riddler element type (ADR-0001, Decisions 6, 8 and 11, and the Note of
// 2026-12-11 on the DOM components).
//
// Each draws plain semantic HTML carrying riddler_live_view's markup at
// v0.3.0: the class `riddler-<type>` and the `data-riddler-*` attributes a
// host's stylesheet selects on. No stylesheet ships, so a `row` lays nothing
// out until the host's own stylesheet does. An `accessible_label` is the
// `aria-label` of the node a visitor reaches, an `accessible_description` a
// hidden text that node names in its `aria-describedby`. The findings that
// name an element are drawn beside it; a finding shows its `authorMessage`
// where it has one, else its `message`.
//
// A default is a function of its own element's `ElementProps`, so a host
// reads one back out of `defaultComponents` and wraps it with no cast. What a
// default reads beyond its props - the host's `baseUrl`, its zone, the text
// for a held secret, the outcomes the screen's moves list and the notice a
// blocked screen draws - it reads from the `Journey` component around it.
//
// Nothing here logs, and a secret question's input is filled from that
// question's own hook alone, never from the element the server presented.

import {
  createElement,
  Fragment,
  type ReactElement,
  type ReactNode,
  useContext,
  useId,
} from "react";
import type { RiddlerElement } from "../core/elements.generated.js";
import type { JourneyFinding } from "../core/envelope.js";
import { instantFor, wallFor } from "../hooks/datetime.js";
import { DrawingContext } from "../hooks/drawing.js";
import type { ElementProps, RiddlerComponents, RiddlerElementOf } from "../hooks/types.js";
import { imageSource, linkTarget } from "../hooks/urls.js";

type Props<T extends keyof RiddlerComponents> = ElementProps<RiddlerElementOf<T>>;

/** An element drawn with `props`, every `undefined` or `null` attribute left off. */
function el(tag: string, props: Record<string, unknown>, ...children: ReactNode[]): ReactElement {
  const drawn: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(props)) {
    if (value !== undefined && value !== null) drawn[name] = value;
  }
  return createElement(tag, drawn, ...children);
}

/** `text` where it is a string with something other than spaces in it; null otherwise. */
function present(text: unknown): string | null {
  return typeof text === "string" && text.trim() !== "" ? text : null;
}

/** A weight as drawn: a number above zero, as riddler presents one on a row's element. */
function weightOf(element: { weight?: unknown }): string | undefined {
  const { weight } = element;
  return typeof weight === "number" && weight > 0 ? String(weight) : undefined;
}

function joinIds(ids: readonly (string | null | undefined)[]): string | undefined {
  const kept = ids.filter((id): id is string => typeof id === "string" && id !== "");
  return kept.length === 0 ? undefined : kept.join(" ");
}

function classes(base: string, extra?: string | null): string {
  return extra ? `${base} ${extra}` : base;
}

interface Accessible {
  readonly label: string | null;
  readonly description: string | null;
  readonly descriptionId: string | null;
}

function accessibleOf(
  element: { accessible_label?: unknown; accessible_description?: unknown },
  base: string,
): Accessible {
  const description = present(element.accessible_description);
  return {
    label: present(element.accessible_label),
    description,
    descriptionId: description === null ? null : `${base}-accessible-description`,
  };
}

/** The hidden text an element names as its accessible description; nothing where it has none. */
function accessibleDescription(accessible: Accessible): ReactNode {
  if (accessible.description === null || accessible.descriptionId === null) return null;
  return el(
    "span",
    {
      id: accessible.descriptionId,
      hidden: true,
      className: "riddler-accessible-description",
      "data-riddler-accessible-description": "",
    },
    accessible.description,
  );
}

/** What a finding shows: its `authorMessage` where it has one, else its `message`. */
export function findingText(finding: JourneyFinding): string {
  return present(finding.authorMessage) ?? finding.message;
}

/** The `id` of each finding drawn beside an element. */
function findingIds(findings: readonly JourneyFinding[], base: string): string[] {
  return findings.map((_finding, index) => `${base}-finding-${index + 1}`);
}

/** Each finding as a paragraph that can take focus; `role` is set for the screen's own. */
export function findingList(
  findings: readonly JourneyFinding[],
  base: string,
  role?: string,
): ReactNode[] {
  return findings.map((finding, index) =>
    el(
      "p",
      {
        key: `${base}-finding-${index + 1}`,
        id: `${base}-finding-${index + 1}`,
        tabIndex: -1,
        role,
        className: "riddler-finding",
        "data-riddler-finding": finding.code,
      },
      findingText(finding),
    ),
  );
}

/** The attributes on the markup of every element. */
function marks(type: string, element: { key?: unknown; weight?: unknown }) {
  return {
    "data-riddler-element": type,
    "data-riddler-key": typeof element.key === "string" ? element.key : undefined,
    "data-riddler-weight": weightOf(element),
  };
}

/** An element a default does not draw keeps its findings, drawn in its place. */
function findingsAlone(findings: readonly JourneyFinding[], base: string): ReactNode {
  return findings.length === 0
    ? null
    : createElement(Fragment, null, ...findingList(findings, base));
}

/** An element's own markup, then its hidden description, then its findings. */
function withExtras(
  node: ReactNode,
  accessible: Accessible,
  findings: readonly JourneyFinding[],
  base: string,
): ReactElement {
  return createElement(
    Fragment,
    null,
    node,
    accessibleDescription(accessible),
    ...findingList(findings, base),
  );
}

/** The value a field shows: text or a number as text, else empty. */
function shown(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

/** The control an event came from, as much of it as these components read. */
interface Field {
  readonly value: string;
  readonly checked: boolean;
  readonly options?: ArrayLike<{ readonly value: string; readonly selected: boolean }>;
}

function fieldOf(event: { readonly currentTarget: unknown }): Field {
  return event.currentTarget as Field;
}

function DefaultHeading(props: Props<"heading">): ReactNode {
  const base = useId();
  const { element, findings } = props;
  const text = present(element.text);
  const { level } = element;
  if (text === null || !Number.isInteger(level) || level < 1 || level > 6) {
    return findingsAlone(findings, base);
  }
  const accessible = accessibleOf(element, base);
  const ids = findingIds(findings, base);
  return withExtras(
    el(
      `h${level}`,
      {
        className: "riddler-heading",
        ...marks("heading", element),
        "aria-label": accessible.label,
        "aria-describedby": joinIds([...ids, accessible.descriptionId]),
      },
      text,
    ),
    accessible,
    findings,
    base,
  );
}

function DefaultText(props: Props<"text">): ReactNode {
  const base = useId();
  const { element, findings } = props;
  const accessible = accessibleOf(element, base);
  const ids = findingIds(findings, base);
  const style = element.style === "caption" ? "riddler-text-caption" : "riddler-text-body";
  return withExtras(
    el(
      "p",
      {
        className: classes("riddler-text", style),
        ...marks("text", element),
        "aria-describedby": joinIds([...ids, accessible.descriptionId]),
      },
      typeof element.text === "string" ? element.text : null,
    ),
    accessible,
    findings,
    base,
  );
}

function DefaultImage(props: Props<"image">): ReactNode {
  const base = useId();
  const { baseUrl } = useContext(DrawingContext);
  const { element, findings } = props;
  const src = imageSource(element.src, baseUrl);
  if (src === null) return findingsAlone(findings, base);
  const accessible = accessibleOf(element, base);
  const ids = findingIds(findings, base);
  return withExtras(
    el("img", {
      src,
      alt: typeof element.alt === "string" ? element.alt : "",
      className: "riddler-image",
      ...marks("image", element),
      "data-riddler-size": present(element.size),
      "data-riddler-fit": present(element.fit),
      "aria-label": accessible.label,
      "aria-describedby": joinIds([...ids, accessible.descriptionId]),
    }),
    accessible,
    findings,
    base,
  );
}

function DefaultDivider(props: Props<"divider">): ReactNode {
  const base = useId();
  const { element, findings } = props;
  const accessible = accessibleOf(element, base);
  const ids = findingIds(findings, base);
  return withExtras(
    el("hr", {
      className: "riddler-divider",
      ...marks("divider", element),
      "aria-label": accessible.label,
      "aria-describedby": joinIds([...ids, accessible.descriptionId]),
    }),
    accessible,
    findings,
    base,
  );
}

function DefaultLink(props: Props<"link">): ReactNode {
  const base = useId();
  const { baseUrl } = useContext(DrawingContext);
  const { element, findings } = props;
  const href = linkTarget(element.href, baseUrl);
  const label = present(element.label);
  if (href === null || label === null) return findingsAlone(findings, base);
  const accessible = accessibleOf(element, base);
  const ids = findingIds(findings, base);
  return withExtras(
    el(
      "a",
      {
        href,
        className: "riddler-link",
        ...marks("link", element),
        "data-riddler-style": present(element.style),
        "aria-label": accessible.label,
        "aria-describedby": joinIds([...ids, accessible.descriptionId]),
      },
      label,
    ),
    accessible,
    findings,
    base,
  );
}

type TextDrawnAs = "field" | "multiline" | "slider" | "stepper" | "date" | "time" | "datetime";

function whole(value: unknown): boolean {
  return typeof value !== "number" || Number.isInteger(value);
}

/** How a text question is drawn: by its style where riddler_live_view draws that style for its format, else by its format. */
function textDrawnAs(element: RiddlerElementOf<"text_question">): TextDrawnAs {
  const { format, style, min, max } = element;
  const numeric = format === "integer" || format === "number";
  const wholeBounds = format !== "integer" || (whole(min) && whole(max));
  if (style === "multiline" && (format === undefined || format === "pattern")) return "multiline";
  if (style === "slider" && numeric && typeof min === "number" && typeof max === "number") {
    return wholeBounds ? "slider" : "field";
  }
  if (style === "stepper" && numeric) return wholeBounds ? "stepper" : "field";
  if (format === "date" || format === "time" || format === "datetime") return format;
  return "field";
}

function inputType(drawnAs: TextDrawnAs, format: string | undefined): string {
  switch (drawnAs) {
    case "slider":
      return "range";
    case "stepper":
      return "number";
    case "date":
      return "date";
    case "time":
      return "time";
    case "datetime":
      return "datetime-local";
    default:
      return format === "email" ? "email" : format === "phone" ? "tel" : "text";
  }
}

const withSeconds = /^\d{2}:\d{2}:\d{2}$/;

function DefaultTextQuestion(props: Props<"text_question">): ReactNode {
  const base = useId();
  const { zone } = useContext(DrawingContext);
  const { element, findings, value, setValue } = props;
  const drawnAs = textDrawnAs(element);
  const accessible = accessibleOf(element, base);
  const help = present(element.help);
  const helpId = help === null ? null : `${base}-help`;
  const ids = findingIds(findings, base);
  const inputId = `${base}-input`;
  const common = {
    id: inputId,
    placeholder: present(element.placeholder),
    required: element.required === true,
    "aria-label": accessible.label,
    "aria-invalid": findings.length > 0 ? "true" : undefined,
    "aria-describedby": joinIds([...ids, helpId, accessible.descriptionId]),
    "data-riddler-input": "",
  };
  let control: ReactElement;
  if (drawnAs === "multiline") {
    control = el("textarea", {
      ...common,
      className: "riddler-input riddler-textarea",
      value: shown(value),
      onChange: (event: { currentTarget: unknown }) => setValue(fieldOf(event).value),
    });
  } else {
    let bounds: { min?: unknown; max?: unknown; step?: unknown } = {};
    let drawnValue = shown(value);
    let onChange = (event: { currentTarget: unknown }) => setValue(fieldOf(event).value);
    if (drawnAs === "date" || drawnAs === "time") {
      const min = present(element.min);
      const max = present(element.max);
      const seconds =
        drawnAs === "time" && [drawnValue, min, max].some((v) => v !== null && withSeconds.test(v));
      bounds = { min, max, step: seconds ? "1" : undefined };
    } else if (drawnAs === "datetime") {
      const min = wallFor(element.min, zone);
      drawnValue = wallFor(value, zone) ?? "";
      const max = wallFor(element.max, zone);
      const seconds = [drawnValue, min, max].some((v) => v !== null && v.length === 19);
      bounds = { min, max, step: seconds ? "1" : undefined };
      onChange = (event) => {
        const wall = fieldOf(event).value;
        setValue(wall === "" ? "" : instantFor(wall, zone));
      };
    } else if (drawnAs === "slider" || drawnAs === "stepper") {
      const { step } = element;
      bounds = {
        min: typeof element.min === "number" ? element.min : undefined,
        max: typeof element.max === "number" ? element.max : undefined,
        step:
          typeof step === "number" && step > 0
            ? step
            : element.format === "number"
              ? "any"
              : undefined,
      };
    }
    control = el("input", {
      ...common,
      type: inputType(drawnAs, element.format),
      className: "riddler-input",
      value: drawnValue,
      ...bounds,
      onChange,
    });
  }
  return el(
    "div",
    {
      className: "riddler-text-question",
      ...marks("text_question", element),
      "data-riddler-style": present(element.style),
    },
    el(
      "label",
      { htmlFor: inputId, className: "riddler-label", "data-riddler-label": "" },
      element.label,
    ),
    control,
    ...findingList(findings, base),
    help === null
      ? null
      : el("p", { id: helpId, className: "riddler-help", "data-riddler-help": "" }, help),
    accessibleDescription(accessible),
  );
}

type ChoiceDrawnAs = "inputs" | "select" | "search";

function DefaultChoiceQuestion(props: Props<"choice_question">): ReactNode {
  const base = useId();
  const { element, findings, value, setValue } = props;
  const many = element.select === "many";
  const options = Array.isArray(element.answer_options) ? element.answer_options : [];
  const chosen: readonly string[] = many
    ? Array.isArray(value)
      ? value.filter((v): v is string => typeof v === "string")
      : []
    : typeof value === "string"
      ? [value]
      : [];
  const searchable = element.searchable === true;
  const drawnAs: ChoiceDrawnAs =
    !many && searchable
      ? "search"
      : (!many && element.style === "dropdown") || (many && element.style === "list")
        ? "select"
        : "inputs";
  const accessible = accessibleOf(element, base);
  const help = present(element.help);
  const helpId = help === null ? null : `${base}-help`;
  const ids = findingIds(findings, base);
  const legendId = `${base}-legend`;
  const controlId = `${base}-input`;
  const invalid = findings.length > 0 ? "true" : undefined;
  const describedBy = joinIds([...ids, helpId, accessible.descriptionId]);
  const required = !many && element.required === true;
  const optionId = (index: number) => `${base}-option-${index + 1}`;
  const descriptionId = (index: number) => `${optionId(index)}-description`;
  const described = options.map((option) => present(option.description));
  const controlLabelledBy = accessible.label === null ? legendId : undefined;
  const pick = (optionValue: string, on: boolean) => {
    if (!many) {
      setValue(optionValue);
      return;
    }
    const rest = chosen.filter((v) => v !== optionValue);
    setValue(on ? [...rest, optionValue] : rest);
  };

  let controls: ReactNode[];
  if (drawnAs === "inputs") {
    controls = options.map((option, index) => {
      const description = described[index] ?? null;
      return el(
        "div",
        {
          key: optionId(index),
          className: element.style === "chips" ? "riddler-option riddler-chip" : "riddler-option",
          "data-riddler-option": option.value,
        },
        el("input", {
          type: many ? "checkbox" : "radio",
          id: optionId(index),
          name: base,
          value: option.value,
          checked: chosen.includes(option.value),
          required,
          "aria-invalid": invalid,
          "aria-describedby": joinIds([...ids, description === null ? null : descriptionId(index)]),
          className: "riddler-input",
          "data-riddler-input": "",
          onChange: (event: { currentTarget: unknown }) =>
            pick(option.value, fieldOf(event).checked),
        }),
        el(
          "label",
          { htmlFor: optionId(index), className: "riddler-label", "data-riddler-label": "" },
          option.label,
        ),
        description === null
          ? null
          : el(
              "p",
              {
                id: descriptionId(index),
                className: "riddler-option-description",
                "data-riddler-option-description": option.value,
              },
              description,
            ),
      );
    });
  } else {
    const control =
      drawnAs === "search"
        ? [
            el("input", {
              key: "search",
              type: "text",
              id: controlId,
              value: chosen[0] ?? "",
              list: `${base}-options`,
              autoComplete: "off",
              required,
              "aria-label": accessible.label,
              "aria-invalid": invalid,
              "aria-describedby": describedBy,
              "aria-labelledby": controlLabelledBy,
              className: "riddler-input riddler-search",
              "data-riddler-input": "",
              onChange: (event: { currentTarget: unknown }) => setValue(fieldOf(event).value),
            }),
            el(
              "datalist",
              { key: "options", id: `${base}-options`, className: "riddler-options" },
              ...options.map((option, index) =>
                el(
                  "option",
                  {
                    key: optionId(index),
                    value: option.value,
                    "aria-describedby": described[index] ? descriptionId(index) : undefined,
                    className: "riddler-option",
                    "data-riddler-option": option.value,
                  },
                  option.label,
                ),
              ),
            ),
          ]
        : [
            el(
              "select",
              {
                key: "select",
                id: controlId,
                multiple: many,
                value: many ? [...chosen] : (chosen[0] ?? ""),
                required,
                "aria-label": accessible.label,
                "aria-invalid": invalid,
                "aria-describedby": describedBy,
                "aria-labelledby": controlLabelledBy,
                className: "riddler-select",
                "data-riddler-input": "",
                onChange: (event: { currentTarget: unknown }) => {
                  const field = fieldOf(event);
                  if (!many) {
                    setValue(field.value);
                    return;
                  }
                  const picked: string[] = [];
                  const list = field.options ?? [];
                  for (let i = 0; i < list.length; i += 1) {
                    const option = list[i];
                    if (option?.selected) picked.push(option.value);
                  }
                  setValue(picked);
                },
              },
              many ? null : el("option", { key: "none", value: "" }),
              ...options.map((option, index) =>
                el(
                  "option",
                  {
                    key: optionId(index),
                    value: option.value,
                    className: "riddler-option",
                    "data-riddler-option": option.value,
                    "aria-describedby": described[index] ? descriptionId(index) : undefined,
                  },
                  option.label,
                ),
              ),
            ),
          ];
    const withDescriptions = options.filter((_option, index) => described[index]);
    controls = [
      ...control,
      withDescriptions.length === 0
        ? null
        : el(
            "dl",
            {
              key: "descriptions",
              className: "riddler-option-descriptions",
              "data-riddler-option-descriptions": "",
            },
            ...options.flatMap((option, index) => {
              const description = described[index];
              if (!description) return [];
              return [
                el(
                  "dt",
                  { key: `${optionId(index)}-label`, className: "riddler-option-label" },
                  option.label,
                ),
                el(
                  "dd",
                  {
                    key: `${optionId(index)}-description`,
                    id: descriptionId(index),
                    className: "riddler-option-description",
                    "data-riddler-option-description": option.value,
                  },
                  description,
                ),
              ];
            }),
          ),
    ];
  }

  return el(
    "fieldset",
    {
      className: "riddler-choice-question",
      ...marks("choice_question", element),
      "data-riddler-select": many ? "many" : "one",
      "data-riddler-min-selections":
        many && Number.isInteger(element.min_selections)
          ? String(element.min_selections)
          : undefined,
      "data-riddler-max-selections":
        many && Number.isInteger(element.max_selections)
          ? String(element.max_selections)
          : undefined,
      "data-riddler-style": present(element.style),
      "data-riddler-searchable": searchable ? "true" : undefined,
      "aria-label": accessible.label,
      "aria-describedby": describedBy,
    },
    el(
      "legend",
      { id: legendId, className: "riddler-legend", "data-riddler-legend": "" },
      element.label,
    ),
    ...controls,
    ...findingList(findings, base),
    help === null
      ? null
      : el("p", { id: helpId, className: "riddler-help", "data-riddler-help": "" }, help),
    accessibleDescription(accessible),
  );
}

function DefaultBooleanQuestion(props: Props<"boolean_question">): ReactNode {
  const base = useId();
  const { element, findings, value, setValue } = props;
  const accessible = accessibleOf(element, base);
  const help = present(element.help);
  const helpId = help === null ? null : `${base}-help`;
  const ids = findingIds(findings, base);
  const inputId = `${base}-input`;
  return el(
    "div",
    { className: "riddler-boolean-question", ...marks("boolean_question", element) },
    el("input", {
      type: "checkbox",
      id: inputId,
      checked: value === true,
      required: element.required === true,
      "aria-label": accessible.label,
      "aria-invalid": findings.length > 0 ? "true" : undefined,
      "aria-describedby": joinIds([...ids, helpId, accessible.descriptionId]),
      className: "riddler-input",
      "data-riddler-input": "",
      onChange: (event: { currentTarget: unknown }) => setValue(fieldOf(event).checked),
    }),
    el(
      "label",
      { htmlFor: inputId, className: "riddler-label", "data-riddler-label": "" },
      element.label,
    ),
    ...findingList(findings, base),
    help === null
      ? null
      : el("p", { id: helpId, className: "riddler-help", "data-riddler-help": "" }, help),
    accessibleDescription(accessible),
  );
}

function DefaultSecretQuestion(props: Props<"secret_question">): ReactNode {
  const base = useId();
  const { heldText } = useContext(DrawingContext);
  const { element, findings, value, setValue } = props;
  const held = element.held === true;
  const accessible = accessibleOf(element, base);
  const help = present(element.help);
  const helpId = help === null ? null : `${base}-help`;
  const heldId = held ? `${base}-held` : null;
  const ids = findingIds(findings, base);
  const inputId = `${base}-input`;
  return el(
    "div",
    { className: "riddler-secret-question", ...marks("secret_question", element) },
    el(
      "label",
      { htmlFor: inputId, className: "riddler-label", "data-riddler-label": "" },
      element.label,
    ),
    el("input", {
      type: "password",
      id: inputId,
      autoComplete: "off",
      // What the visitor typed, held by this question's own hook; the
      // element the server presented is never read for it.
      value: typeof value === "string" ? value : "",
      required: element.required === true && !held,
      "aria-label": accessible.label,
      "aria-invalid": findings.length > 0 ? "true" : undefined,
      "aria-describedby": joinIds([...ids, heldId, helpId, accessible.descriptionId]),
      className: "riddler-input",
      "data-riddler-input": "",
      onChange: (event: { currentTarget: unknown }) => setValue(fieldOf(event).value),
    }),
    ...findingList(findings, base),
    heldId === null
      ? null
      : el("p", { id: heldId, className: "riddler-held", "data-riddler-held": "" }, heldText),
    help === null
      ? null
      : el("p", { id: helpId, className: "riddler-help", "data-riddler-help": "" }, help),
    accessibleDescription(accessible),
  );
}

function DefaultButton(props: Props<"button">): ReactNode {
  const base = useId();
  const { outcomes, noticeId } = useContext(DrawingContext);
  const { element, findings, blocked, press } = props;
  const { outcome } = element;
  if (typeof outcome !== "string" || (outcomes !== null && !outcomes.includes(outcome))) {
    return findingsAlone(findings, base);
  }
  const accessible = accessibleOf(element, base);
  const ids = findingIds(findings, base);
  const notice = blocked ? noticeId : null;
  const validates = element.validates !== false;
  return withExtras(
    el(
      "button",
      {
        type: "button",
        disabled: blocked,
        onClick: () => press(),
        "aria-label": accessible.label,
        "aria-describedby": joinIds([notice, ...ids, accessible.descriptionId]),
        "data-riddler-blocked": blocked ? (noticeId ?? "") : undefined,
        className: "riddler-button",
        ...marks("button", element),
        "data-riddler-outcome": outcome,
        "data-riddler-validates": String(validates),
        "data-riddler-style": present(element.style),
      },
      element.label,
    ),
    accessible,
    findings,
    base,
  );
}

function DefaultGroup(props: Props<"group">): ReactNode {
  const base = useId();
  const { element, findings, children } = props;
  const title = present(element.title);
  const accessible = accessibleOf(element, base);
  const ids = findingIds(findings, base);
  const common = {
    className: "riddler-group",
    ...marks("group", element),
    "data-riddler-style": present(element.style),
    "aria-describedby": joinIds([...ids, accessible.descriptionId]),
  };
  const node =
    title === null
      ? el("div", common, children)
      : el(
          "fieldset",
          { ...common, "aria-label": accessible.label },
          el("legend", { className: "riddler-legend", "data-riddler-legend": "" }, title),
          children,
        );
  return withExtras(node, accessible, findings, base);
}

function DefaultRow(props: Props<"row">): ReactNode {
  const base = useId();
  const { element, findings, children } = props;
  const accessible = accessibleOf(element, base);
  const ids = findingIds(findings, base);
  return withExtras(
    el(
      "div",
      {
        className: "riddler-row",
        ...marks("row", element),
        "data-riddler-align": present(element.align),
        "data-riddler-justify": present(element.justify),
        "aria-describedby": joinIds([...ids, accessible.descriptionId]),
      },
      children,
    ),
    accessible,
    findings,
    base,
  );
}

/**
 * The components this binding draws riddler's twelve element types with.
 * Each is a function of its own element's `ElementProps`, so a host reads
 * one back out, `defaultComponents.text` say, and draws or wraps it with no
 * cast; `components` passed to `useJourney` or `Journey` are merged over
 * them, and any of them may be replaced.
 */
export const defaultComponents: {
  readonly [T in RiddlerElement["type"]]: (
    props: ElementProps<Extract<RiddlerElement, { type: T }>>,
  ) => ReactNode;
} = Object.freeze({
  heading: DefaultHeading,
  text: DefaultText,
  image: DefaultImage,
  divider: DefaultDivider,
  link: DefaultLink,
  text_question: DefaultTextQuestion,
  choice_question: DefaultChoiceQuestion,
  boolean_question: DefaultBooleanQuestion,
  secret_question: DefaultSecretQuestion,
  button: DefaultButton,
  group: DefaultGroup,
  row: DefaultRow,
});
