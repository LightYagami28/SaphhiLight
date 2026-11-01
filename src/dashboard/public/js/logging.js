document.addEventListener("DOMContentLoaded", function () {
  var guildId = document.body.dataset.guildId;

  document.querySelectorAll(".save-row").forEach(function (btn) {
    btn.addEventListener("click", async function () {
      var row = btn.closest("tr");
      var category = row.dataset.category;
      var channelId = row.querySelector(".channel-select").value;
      var enabled = row.querySelector(".enabled-check").checked;
      btn.textContent = "Saving...";
      try {
        await apiFetch("/api/guilds/" + guildId + "/logging/" + category, {
          method: "PATCH",
          body: JSON.stringify({ channelId: channelId, enabled: enabled }),
        });
        btn.textContent = "Saved";
      } catch (err) {
        console.error(err);
        btn.textContent = "Error";
      }
      setTimeout(function () { btn.textContent = "Save"; }, 1500);
    });
  });
});
