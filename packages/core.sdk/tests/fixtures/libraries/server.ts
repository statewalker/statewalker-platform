// A server part importing its api (research 10's bundle check): it reads tokens only, as hello's
// server part does. `./api-s.js` is replaced by each twin when bundled.
import { CountGreetings, Greet, GreetingJob, GreetLater } from "./api-s.js";

export default {
  fetch: () => Response.json([Greet.id, CountGreetings.id, GreetLater.input, GreetingJob.errors]),
};
