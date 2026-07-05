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
    table.innerHTML =
      "<thead><tr><th>#</th><th>Type</th><th>User</th><th>Reason</th></tr></thead><tbody>" +
      cases
        .map(function (c) {
          return "<tr><td>" + c.caseNumber + "</td><td>" + c.type + "</td><td>" + c.userId + "</td><td>" + (c.reason || "") + "</td></tr>";
        })
        .join("") +
      "</tbody>";
    container.appendChild(table);
  });
});
