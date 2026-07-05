document.addEventListener("DOMContentLoaded", function () {
  var guildId = document.body.dataset.guildId;
  var form = document.getElementById("general-form");
  var status = document.getElementById("status");

  form.addEventListener("submit", async function (e) {
    e.preventDefault();
    status.textContent = "Saving...";
    try {
      await apiFetch("/api/guilds/" + guildId + "/general", {
        method: "PATCH",
        body: JSON.stringify({
          dateFormat: form.dateFormat.value,
          durationLanguage: form.durationLanguage.value,
          deleteDataOnKick: form.deleteDataOnKick.checked,
        }),
      });
      status.textContent = "Saved.";
    } catch (err) {
      status.textContent = "Error: " + err.message;
    }
  });
});
