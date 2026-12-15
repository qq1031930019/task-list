import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";

// 屏蔽 WebView 原生右键菜单（文本输入区域内保留复制/粘贴菜单）
document.addEventListener("contextmenu", (event) => {
  const target = event.target;
  if (target instanceof HTMLElement) {
    if (target.isContentEditable) return;
    const tag = target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
  }
  event.preventDefault();
});

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
