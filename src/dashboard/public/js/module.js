document.addEventListener("DOMContentLoaded", function () {
  var guildId = document.body.dataset.guildId;
  var moduleKey = document.body.dataset.module;
  var supportsToggle = document.body.dataset.supportsToggle === "true";
  var baseUrl = "/api/guilds/" + guildId + "/" + moduleKey;

  var table = document.getElementById("items-table");
  var columns = JSON.parse(table.dataset.columns);
  var tbody = table.querySelector("tbody");

  function renderRows(items) {
    tbody.innerHTML = "";
    items.forEach(function (item) {
      var tr = document.createElement("tr");
      tr.dataset.id = item.id;
      columns.forEach(function (col) {
        var td = document.createElement("td");
        td.textContent = item[col] !== undefined ? item[col] : "";
        tr.appendChild(td);
      });
      var actionsTd = document.createElement("td");
      if (supportsToggle) {
        var toggleBtn = document.createElement("button");
        toggleBtn.className = "btn secondary";
        toggleBtn.textContent = item.enabled === "Yes" ? "Disable" : "Enable";
        toggleBtn.addEventListener("click", async function () {
          await apiFetch(baseUrl + "/" + item.id, {
            method: "PATCH",
            body: JSON.stringify({ enabled: item.enabled !== "Yes" }),
          });
          await load();
        });
        actionsTd.appendChild(toggleBtn);
      }
      var deleteBtn = document.createElement("button");
      deleteBtn.className = "btn danger";
      deleteBtn.textContent = "Delete";
      deleteBtn.addEventListener("click", async function () {
        await apiFetch(baseUrl + "/" + item.id, { method: "DELETE" });
        await load();
      });
      actionsTd.appendChild(deleteBtn);
      tr.appendChild(actionsTd);
      tbody.appendChild(tr);
    });
  }

  async function load() {
    var items = await apiFetch(baseUrl);
    renderRows(items);
  }

  document.getElementById("create-form").addEventListener("submit", async function (e) {
    e.preventDefault();
    var status = document.getElementById("create-status");
    var formData = new FormData(e.target);
    var body = {};
    formData.forEach(function (value, key) { body[key] = value; });
    e.target.querySelectorAll('input[type="checkbox"]').forEach(function (cb) { body[cb.name] = cb.checked; });

    status.textContent = "Creating...";
    try {
      await apiFetch(baseUrl, { method: "POST", body: JSON.stringify(body) });
      status.textContent = "Created.";
      e.target.reset();
      await load();
    } catch (err) {
      status.textContent = "Error: " + err.message;
    }
  });

  load().catch(function (err) { console.error(err); });
});
