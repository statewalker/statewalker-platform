// The browser client for HTTP runtimes (workerd, CellB on Node): served by the configuration's
// Worker at /client. It attaches to an active app runtime, reads a resource's markdown view, writes it back.
export const CLIENT_PAGE = `<!doctype html><meta charset="utf-8"><title>Active app runtime client</title>
<h1>Active app runtime client</h1>
<label>Configuration <input id="config"></label>
<button id="read">Read markdown view</button> <button id="write">Write back</button>
<textarea id="md" rows="8" cols="60"></textarea><div id="html"></div>
<script type="module">
  const base = location.pathname.replace(/client$/, "");
  const url = () => base + "configs/" + document.querySelector("#config").value + "/resource/notes/readme.md?view=markdown";
  window.readView = async () => {
    const r = await (await fetch(url())).json();
    document.querySelector("#md").value = r.result.markdown;
    document.querySelector("#html").innerHTML = r.result.html;
    return r;
  };
  window.writeBack = async () => (await fetch(url(), { method: "PUT", body: document.querySelector("#md").value })).json();
  document.querySelector("#read").onclick = readView;
  document.querySelector("#write").onclick = writeBack;
</script>`;
