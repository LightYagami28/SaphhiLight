document.addEventListener("DOMContentLoaded", function () {
  var guildId = document.body.dataset.guildId;
  var status = document.getElementById("status");

  document.querySelectorAll(".checkout-btn").forEach(function (btn) {
    btn.addEventListener("click", async function () {
      status.textContent = "Redirecting to checkout...";
      try {
        var result = await apiFetch("/api/guilds/" + guildId + "/branding/checkout", {
          method: "POST",
          body: JSON.stringify({ tier: btn.dataset.tier, period: btn.dataset.period }),
        });
        window.location.href = result.url;
      } catch (err) {
        status.textContent = "Error: " + err.message;
      }
    });
  });
});
