# Guests

<form method="post" action="/api/guests"><input name="name" placeholder="Your name"> <button>Sign</button></form>

```js
const guests = await fetch("/api/guests").then((r) => r.json());
```

${guests.length} signed: ${guests.map((g) => g.name).join(", ")}.

```js
const today = await FileAttachment("data/now.json").json();
```

It is ${today.high} °C in ${today.city}.
