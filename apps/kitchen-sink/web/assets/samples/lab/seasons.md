# The year in SQL

Cells marked `sql` ask the tables of `weather.database.json`, which stands beside this notebook. Back to [Paris](index.md).

## Warm months

```js
const least = view(Inputs.range([0, 25], { step: 1, value: 15, label: "At least, °C" }));
```

This one is asked as you look at the page, with the value you choose.

```sql output=warm echo
select month, high from months where high >= ${least}
```

${warm.length} months have ${least} °C or more.

## The whole year

This one was asked when the site was built (`save`): the page has its answer alone, and needs no engine for it.

```sql save echo
select max(high) as warmest, min(high) as coldest, round(avg(high), 1) as mean from months
```
