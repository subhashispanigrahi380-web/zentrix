import { IconCheck, IconCopy } from "./Icons.js";

const { useState } = React;
const h = React.createElement;

export default function CopyButton({ text, label = "Copy JSON" }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const el = document.createElement("textarea");
        el.value = text;
        el.setAttribute("readonly", "");
        el.style.position = "absolute";
        el.style.left = "-9999px";
        document.body.appendChild(el);
        el.select();
        document.execCommand("copy");
        document.body.removeChild(el);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  };

  return h(
    "button",
    {
      type: "button",
      className: "btn btn-secondary btn-sm",
      onClick: handleCopy,
      disabled: !text,
    },
    copied ? h(IconCheck, { size: 13 }) : h(IconCopy, { size: 13 }),
    copied ? "Copied" : label
  );
}
