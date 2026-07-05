document.addEventListener("DOMContentLoaded", function () {
  var guildId = document.body.dataset.guildId;

  document.querySelectorAll(".resolve-btn").forEach(function (btn) {
    btn.addEventListener("click", async function () {
      var row = btn.closest("tr");
      var id = row.dataset.id;
      try {
        await apiFetch("/api/guilds/" + guildId + "/appeals/submissions/" + id + "/resolve", {
          method: "POST",
          body: JSON.stringify({ status: btn.dataset.status }),
        });
        row.remove();
      } catch (err) {
        alert("Error: " + err.message);
      }
    });
  });
});
