import { greet } from "./greet.ts";

const h1 = document.getElementById("greeting");
if (h1) h1.textContent = greet("Alice");
