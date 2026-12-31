// The data and the page of the tests.

export const COSTS = `date,room,item,amount
2026-01-10,Kitchen,Tiles,120.5
2026-01-20,Bath,Tap,80
2026-02-03,Kitchen,Oven,600
2026-02-11,Roof,Slates,900
`;
export const PAGE = `-- what the cabin costs
select 'title' as component, 'Cabin' as contents;

select 'choice' as component, 'room' as name, 'Room' as label;
select 'All' as value union all (select distinct room from costs order by 1);

select 'number' as component, 'Spent' as title, sum(amount) as value, '€' as unit
from costs where $room in ('All', room);

select 'chart' as component, 'By month' as title, 'bar' as kind;
select strftime(date, '%Y-%m') as month, sum(amount) as spent
from costs where $room in ('All', room) group by 1 order by 1;

select 'table' as component, 'Items' as title;
select item, amont
from costs where $room in ('All', room);

select 'link' as component;
select 'The items' as title, 'items.sql' as link;
`;
