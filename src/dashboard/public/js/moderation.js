document.addEventListener("DOMContentLoaded", function () {
  var guildId = document.body.dataset.guildId;
  var form = document.getElementById("mod-form");
  var status = document.getElementById("status");

  form.addEventListener("submit", async function (e) {
    e.preventDefault();
    status.textContent = "Saving...";
    try {
      await apiFetch("/api/guilds/" + guildId + "/moderation/settings", {
        method: "PATCH",
        body: JSON.stringify({
          dmOnPunish: form.dmOnPunish.checked,
          dmOnUnpunish: form.dmOnUnpunish.checked,
          mandatoryReason: form.mandatoryReason.checked,
          useDiscordTimeout: form.useDiscordTimeout.checked,
        }),
      });
      status.textContent = "Saved.";
    } catch (err) {
      status.textContent = "Error: " + err.message;
    }
  });

  apiFetch("/api/guilds/" + guildId + "/moderation/cases").then(function (cases) {
    var container = document.getElementById("cases");
    if (!cases.length) {
      container.textContent = "No cases yet.";
      return;
    }
    var table = document.createElement("table");
    var thead = document.createElement("thead");
    var headRow = document.createElement("tr");
    ["#", "Type", "User", "Reason"].forEach(function (label) {
      var th = document.createElement("th");
      th.textContent = label;
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    var tbody = document.createElement("tbody");
    cases.forEach(function (c) {
      var tr = document.createElement("tr");
      [c.caseNumber, c.type, c.userId, c.reason || ""].forEach(function (value) {
        var td = document.createElement("td");
        td.textContent = value == null ? "" : String(value);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(thead);
    table.appendChild(tbody);
    container.appendChild(table);
  }).catch(function (err) { console.error(err); });
});
