import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./app/App";
import { registerServiceWorker } from "./app/register-service-worker";
import "./styles/index.css";

const boot = async () => {
  await registerServiceWorker();

  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
};

void boot();
