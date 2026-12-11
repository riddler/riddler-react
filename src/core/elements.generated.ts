// GENERATED FILE - do not edit by hand.
//
// Written by scripts/generate-element-types.mjs from
// vendor/riddler/presented-answer.schema.json,
// vendored from https://github.com/riddler/riddler-ex at v0.10.0
// (e3a656ac5cb3b78a436a580414ee65716109b223).
// The arms of the schema's element definition are the members of `RiddlerElement`.
// To change it, re-vendor with `node scripts/vendor.mjs refresh riddler <tag>` and run
// `pnpm run elements:generate`; the gate's `elements:check` stage fails when this file
// and the vendored schema disagree.

/**
 * A host's own element types, added by TypeScript module augmentation: a host adds
 * each of its types' shapes under any property name, and `JourneyElement` then
 * carries it.
 */
// biome-ignore lint/suspicious/noEmptyInterface: an interface, because a host's module augmentation merges into it; a type alias cannot be augmented
export interface HostElements {}

/**
 * A resolved element. No element carries a condition. The types this schema enumerates are
 * heading, text, image, divider, link, text_question, choice_question, boolean_question,
 * secret_question, button, group and row; an element of one of them carries a key and is
 * held to its type's fields below. An element of any other type needs only its type, and
 * is not refused here. A group and a row are the only elements that carry elements of
 * their own.
 */
export type RiddlerElement =
  | {
      type: "heading";
      key: string;
      /**
       * A row's child's share of the row's length, as the document wrote it: carried only on a
       * row's child and only where the document wrote one. A renderer may ignore it.
       */
      weight?: number;
      /** Rendered, and carried only where the document wrote one. */
      accessible_description?: string;
      /** Rendered, and carried only where the document wrote one. */
      accessible_label?: string;
      level: number;
      text: string;
    }
  | {
      type: "text";
      key: string;
      /**
       * A row's child's share of the row's length, as the document wrote it: carried only on a
       * row's child and only where the document wrote one. A renderer may ignore it.
       */
      weight?: number;
      /** Rendered, and carried only where the document wrote one. */
      accessible_description?: string;
      /** Rendered, and carried only where the document wrote one. */
      accessible_label?: string;
      /**
       * A hint a renderer owns: body and caption are the names offered, and a text carrying none
       * is body.
       */
      style?: string;
      text: string;
    }
  | {
      type: "image";
      key: string;
      /**
       * A row's child's share of the row's length, as the document wrote it: carried only on a
       * row's child and only where the document wrote one. A renderer may ignore it.
       */
      weight?: number;
      /** Rendered, and carried only where the document wrote one. */
      accessible_description?: string;
      /** Rendered, and carried only where the document wrote one. */
      accessible_label?: string;
      /**
       * What a visitor who cannot see the image is told, rendered; the empty string marks it
       * decorative.
       */
      alt: string;
      /** A hint a renderer owns. */
      fit?: string;
      /** A hint a renderer owns. */
      size?: string;
      /**
       * A URL by the document's URL rule: https://, host-relative, or a data: image the document
       * wrote. Never a path.
       */
      src: string;
    }
  | {
      type: "divider";
      key: string;
      /**
       * A row's child's share of the row's length, as the document wrote it: carried only on a
       * row's child and only where the document wrote one. A renderer may ignore it.
       */
      weight?: number;
      /** Rendered, and carried only where the document wrote one. */
      accessible_description?: string;
      /** Rendered, and carried only where the document wrote one. */
      accessible_label?: string;
    }
  | {
      type: "link";
      key: string;
      /**
       * A row's child's share of the row's length, as the document wrote it: carried only on a
       * row's child and only where the document wrote one. A renderer may ignore it.
       */
      weight?: number;
      /** Rendered, and carried only where the document wrote one. */
      accessible_description?: string;
      /** Rendered, and carried only where the document wrote one. */
      accessible_label?: string;
      /**
       * A URL by the document's URL rule: https:// or host-relative, never a data: URL. Never a
       * path.
       */
      href: string;
      label: string;
      /** A hint a renderer owns. */
      style?: string;
    }
  | {
      type: "text_question";
      key: string;
      /**
       * A row's child's share of the row's length, as the document wrote it: carried only on a
       * row's child and only where the document wrote one. A renderer may ignore it.
       */
      weight?: number;
      /** Rendered, and carried only where the document wrote one. */
      accessible_description?: string;
      /** Rendered, and carried only where the document wrote one. */
      accessible_label?: string;
      format?: "email" | "phone" | "pattern" | "integer" | "number" | "date" | "time" | "datetime";
      help?: string;
      label: string;
      /**
       * Carried as the document wrote it; this package reads it only under a format that reads
       * it.
       */
      max?: unknown;
      /** The author's text keyed by finding code, as the document wrote it. */
      messages?: Record<string, string>;
      /**
       * Carried as the document wrote it; this package reads it only under a format that reads
       * it.
       */
      min?: unknown;
      /**
       * Carried as the document wrote it; this package reads it only under a format that reads
       * it.
       */
      pattern?: unknown;
      placeholder?: string;
      required?: boolean;
      /**
       * A hint a renderer owns: the increment a slider or a stepper moves by, carried as the
       * document wrote it. A step that is not a number is refused at admit whatever the format;
       * this package reads its value only under the integer and number formats, and response
       * validation does not read it.
       */
      step?: number;
      /**
       * A hint a renderer owns: multiline, slider and stepper are the names offered, and a
       * question carrying none is a field for one line.
       */
      style?: string;
      value?: unknown;
    }
  | {
      type: "choice_question";
      key: string;
      /**
       * A row's child's share of the row's length, as the document wrote it: carried only on a
       * row's child and only where the document wrote one. A renderer may ignore it.
       */
      weight?: number;
      /** Rendered, and carried only where the document wrote one. */
      accessible_description?: string;
      /** Rendered, and carried only where the document wrote one. */
      accessible_label?: string;
      /**
       * The options the visitor is shown, in order: the options the document wrote, each label
       * and each description rendered, or, for a question that names answer_options_from, the
       * options read from context at that path when the screen was resolved, each its value and
       * its label as the host gave them and not rendered. An empty list where the path held no
       * list of options, which the diagnostics report, or held an empty one. A presented
       * question carries no answer_options_from.
       */
      answer_options: {
        /**
         * A line a renderer shows under the option label, rendered. Only an option the document
         * wrote carries one; an option read from context carries none.
         */
        description?: string;
        label: string;
        value: string;
      }[];
      /** Carried and never consulted. */
      format?: unknown;
      help?: string;
      label: string;
      max_selections?: number;
      /** The author's text keyed by finding code, as the document wrote it. */
      messages?: Record<string, string>;
      min_selections?: number;
      required?: boolean;
      /**
       * A hint a renderer owns: true asks it to let the visitor filter the options. A question
       * carrying none is false.
       */
      searchable?: boolean;
      select: "one" | "many";
      style?: string;
      value?: unknown;
    }
  | {
      type: "boolean_question";
      key: string;
      /**
       * A row's child's share of the row's length, as the document wrote it: carried only on a
       * row's child and only where the document wrote one. A renderer may ignore it.
       */
      weight?: number;
      /** Rendered, and carried only where the document wrote one. */
      accessible_description?: string;
      /** Rendered, and carried only where the document wrote one. */
      accessible_label?: string;
      /** Carried and never consulted. */
      format?: unknown;
      help?: string;
      label: string;
      /** The author's text keyed by finding code, as the document wrote it. */
      messages?: Record<string, string>;
      required?: boolean;
      value?: unknown;
    }
  | {
      type: "secret_question";
      key: string;
      /**
       * A row's child's share of the row's length, as the document wrote it: carried only on a
       * row's child and only where the document wrote one. A renderer may ignore it.
       */
      weight?: number;
      /** Rendered, and carried only where the document wrote one. */
      accessible_description?: string;
      /** Rendered, and carried only where the document wrote one. */
      accessible_label?: string;
      /**
       * Whether the root the host passed holds the sealed form for this question. It is all a
       * secret question carries of its response: never the text the visitor typed and never the
       * sealed string, so it carries no value.
       */
      held: boolean;
      help?: string;
      label: string;
      /** The author's text keyed by finding code, as the document wrote it. */
      messages?: Record<string, string>;
      required?: boolean;
    }
  | {
      type: "button";
      key: string;
      /**
       * A row's child's share of the row's length, as the document wrote it: carried only on a
       * row's child and only where the document wrote one. A renderer may ignore it.
       */
      weight?: number;
      /** Rendered, and carried only where the document wrote one. */
      accessible_description?: string;
      /** Rendered, and carried only where the document wrote one. */
      accessible_label?: string;
      label: string;
      outcome: string;
      style?: string;
      validates?: boolean;
      writes?: Record<string, unknown>;
    }
  | {
      type: "group";
      key: string;
      /**
       * A row's child's share of the row's length, as the document wrote it: carried only on a
       * row's child and only where the document wrote one. A renderer may ignore it.
       */
      weight?: number;
      /** Rendered, and carried only where the document wrote one. */
      accessible_description?: string;
      /** Rendered, and carried only where the document wrote one. */
      accessible_label?: string;
      /**
       * Its shown children, in document order, each an element of this schema; a container with
       * no shown child is absent, so the list is never empty.
       */
      elements: JourneyElement[];
      /**
       * A hint a renderer owns: card and plain are the names offered, and any other string is
       * passed through.
       */
      style?: string;
      /** Rendered, and carried only where the document wrote one. */
      title?: string;
    }
  | {
      type: "row";
      key: string;
      /**
       * A row's child's share of the row's length, as the document wrote it: carried only on a
       * row's child and only where the document wrote one. A renderer may ignore it.
       */
      weight?: number;
      /** Rendered, and carried only where the document wrote one. */
      accessible_description?: string;
      /** Rendered, and carried only where the document wrote one. */
      accessible_label?: string;
      /**
       * Where the children sit across the row, carried only where the document wrote one. A
       * renderer may ignore it.
       */
      align?: "start" | "center" | "end" | "stretch";
      /**
       * Its shown children, in document order, each an element of this schema; a container with
       * no shown child is absent, so the list is never empty.
       */
      elements: JourneyElement[];
      /**
       * How the children are spread along the row, carried only where the document wrote one. A
       * renderer may ignore it.
       */
      justify?: "start" | "center" | "end" | "space_between";
    };

/** An element of riddler's types, of a host's own, or of any other type. */
export type JourneyElement =
  | RiddlerElement
  | HostElements[keyof HostElements]
  | { type: string; key?: string; [field: string]: unknown };
