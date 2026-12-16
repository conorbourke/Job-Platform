// Forwards the old address (jobs.conorbourke.workers.dev) to the new one,
// keeping the path and query. 308 keeps POSTs as POSTs (e.g. scheduled jobs).
export default {
  fetch(request) {
    const url = new URL(request.url);
    url.hostname = url.hostname.replace(/^jobs\./, "dashboard.");
    return Response.redirect(url.toString(), 308);
  },
};
