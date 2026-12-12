import {
  type ComponentMap,
  defaultComponents,
  type ElementProps,
  type RiddlerElement,
} from "@riddler/react";

type TextElement = Extract<RiddlerElement, { type: "text" }>;

export function NoticeText(props: ElementProps<TextElement>) {
  const Text = defaultComponents.text;
  return (
    <div className="library-notice">
      <Text {...props} />
    </div>
  );
}

export const components: ComponentMap = { text: NoticeText };
