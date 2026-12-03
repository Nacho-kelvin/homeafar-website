import { u as r, j as e, H as i, N as s, O as c, E as n, a4 as l, a5 as t, a6 as o, a7 as d, K as m, P as h, F as x, g as a } from "./index-cms-reactfix-20261204.js";

function f() {
  return r("/contact"), e.jsxs(e.Fragment, {
    children: [
      e.jsx(i, { title: "Contact", lead: "We would love to hear from you.", img: "team", pos: "center 45%" }),
      e.jsxs("section", {
        className: "wrap sec",
        children: [
          e.jsx("div", { className: "measure", children: e.jsx(s, { children: "We read every message and reply as soon as we can. HomeAFar cannot offer emergency help: in an emergency in Romania, call 112." }) }),
          e.jsxs("div", {
            className: "split top",
            children: [
              e.jsxs("div", {
                children: [
                  e.jsx("div", { className: "contact-fig", children: e.jsx(c, { main: "chat", accent: "arrow" }) }),
                  e.jsxs("div", {
                    className: "contact-list",
                    children: [
                      e.jsxs("a", { className: "tile ccard", href: `mailto:${n}`, children: [e.jsxs("span", { className: "eyebrow", children: [e.jsx(l, { size: 16, "aria-hidden": "true", focusable: "false" }), "Email"] }), e.jsx("strong", { children: n })] }),
                      e.jsxs("a", { className: "tile ccard", href: t, target: "_blank", rel: "noreferrer", "aria-label": "Instagram @home.a.far (opens in a new tab)", children: [e.jsxs("span", { className: "eyebrow", children: [e.jsx(o, { size: 16, "aria-hidden": "true", focusable: "false" }), "Instagram"] }), e.jsx("strong", { children: "@home.a.far" })] }),
                      e.jsxs("div", { className: "tile ccard", children: [e.jsxs("span", { className: "eyebrow", children: [e.jsx(d, { size: 16, "aria-hidden": "true", focusable: "false" }), "Facebook"] }), e.jsx("strong", { children: "Home AFar" })] })
                    ]
                  }),
                  e.jsx(s, { children: "Please do not include medical details or detailed accounts of incidents in this form." })
                ]
              }),
              e.jsx("div", { className: "tile", children: e.jsx(m, { kind: "contact", categories: ["General question", "Events", "Safe Landing", "Protection & Justice", "Partnerships", "Media"] }) })
            ]
          })
        ]
      }),
      e.jsxs(h, { name: "cafe", pos: "center 50%", align: "left", children: [e.jsx("p", { className: "pb-quote", children: "Come and say hello." }), e.jsx("p", { children: "Write to us, follow along, or join the next gathering." })] }),
      e.jsx(x, { items: [a[1], a[3], a[5]], title: "Before you write" })
    ]
  });
}

export { f as default };
