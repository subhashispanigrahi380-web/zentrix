const h = React.createElement;

function SvgIcon({ size = 15, children }) {
  return h(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.75,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      style: { flexShrink: 0, display: "block" },
      "aria-hidden": "true",
    },
    children
  );
}

export function IconBrand({ size = 14 }) {
  return h(
    SvgIcon,
    { size },
    h("polygon", { points: "12 2 22 20 2 20" })
  );
}

export function IconActivity({ size = 15 }) {
  return h(
    SvgIcon,
    { size },
    h("polyline", { points: "22 12 18 12 15 21 9 3 6 12 2 12" })
  );
}

export function IconTerminal({ size = 15 }) {
  return h(
    SvgIcon,
    { size },
    h("polyline", { points: "4 17 10 11 4 5" }),
    h("line", { x1: 12, y1: 19, x2: 20, y2: 19 })
  );
}

export function IconLayers({ size = 15 }) {
  return h(
    SvgIcon,
    { size },
    h("polygon", { points: "12 2 2 7 12 12 22 7 12 2" }),
    h("polyline", { points: "2 17 12 22 22 17" }),
    h("polyline", { points: "2 12 12 17 22 12" })
  );
}

export function IconGitCompare({ size = 15 }) {
  return h(
    SvgIcon,
    { size },
    h("circle", { cx: 18, cy: 18, r: 3 }),
    h("circle", { cx: 6, cy: 6, r: 3 }),
    h("path", { d: "M13 6h3a2 2 0 0 1 2 2v7" }),
    h("path", { d: "M11 18H8a2 2 0 0 1-2-2V9" })
  );
}

export function IconRefresh({ size = 14 }) {
  return h(
    SvgIcon,
    { size },
    h("polyline", { points: "23 4 23 10 17 10" }),
    h("path", { d: "M20.49 15a9 9 0 1 1-2.12-9.36L23 10" })
  );
}

export function IconPlay({ size = 14 }) {
  return h(
    SvgIcon,
    { size },
    h("polygon", { points: "6 3 20 12 6 21 6 3" })
  );
}

export function IconCopy({ size = 13 }) {
  return h(
    SvgIcon,
    { size },
    h("rect", { x: 9, y: 9, width: 13, height: 13, rx: 2, ry: 2 }),
    h("path", { d: "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" })
  );
}

export function IconCheck({ size = 13 }) {
  return h(
    SvgIcon,
    { size },
    h("polyline", { points: "20 6 9 17 4 12" })
  );
}

export function IconPlus({ size = 14 }) {
  return h(
    SvgIcon,
    { size },
    h("line", { x1: 12, y1: 5, x2: 12, y2: 19 }),
    h("line", { x1: 5, y1: 12, x2: 19, y2: 12 })
  );
}

export function IconCode({ size = 14 }) {
  return h(
    SvgIcon,
    { size },
    h("polyline", { points: "16 18 22 12 16 6" }),
    h("polyline", { points: "8 6 2 12 8 18" })
  );
}

export function IconLink({ size = 13 }) {
  return h(
    SvgIcon,
    { size },
    h("path", { d: "M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" }),
    h("path", { d: "M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" })
  );
}

export function IconClock({ size = 14 }) {
  return h(
    SvgIcon,
    { size },
    h("circle", { cx: 12, cy: 12, r: 10 }),
    h("polyline", { points: "12 6 12 12 16 14" })
  );
}

export function IconShieldCheck({ size = 14 }) {
  return h(
    SvgIcon,
    { size },
    h("path", { d: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" }),
    h("polyline", { points: "9 12 11 14 15 10" })
  );
}

export function IconZap({ size = 14 }) {
  return h(
    SvgIcon,
    { size },
    h("polygon", { points: "13 2 3 14 12 14 11 22 21 10 12 10 13 2" })
  );
}

export function IconDollar({ size = 14 }) {
  return h(
    SvgIcon,
    { size },
    h("line", { x1: 12, y1: 1, x2: 12, y2: 23 }),
    h("path", { d: "M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" })
  );
}
