-- A page that takes input and changes data: Show as a Page, in this file's menu. Its table is made by
-- the loader supplies.csv.ts, and its forms run the action supplies.action.ts.
select 'title' as component, 'Supplies for the cabin' as contents;

select 'input' as component, 'search' as name, 'Search' as label, 'nails, kitchen…' as placeholder;
select 'input' as component, 'open' as name, 'Only what is missing' as label, 'checkbox' as kind;

select 'pages' as component, 'page' as name, 5 as size, count(*) as rows
from supplies
where contains(lower(item || ' ' || room), lower($search)) and not ($open and bought = 1);

select 'table' as component;
select item, room, amount, if(bought = 1, 'yes', 'no') as bought
from supplies
where contains(lower(item || ' ' || room), lower($search)) and not ($open and bought = 1)
order by room, item limit 5 offset ($page - 1) * 5;

select 'form' as component, 'supplies.action.ts' as action, 'Something is missing' as title, 'Add' as button;
select 'item' as name, 'What' as label, true as required;
select 'room' as name, 'Room' as label, 'Kitchen' as value,
  (select list(distinct room order by room) from supplies) as options;
select 'amount' as name, 'How many' as label, 'number' as kind, 1 as value, true as required;

select 'choice' as component, 'id' as name, 'Change' as label;
select id as value, item as label from supplies order by item;

select 'form' as component, 'supplies.action.ts' as action, 'Change it' as title;
select 'id' as name, 'hidden' as kind, $id as value;
select 'item' as name, 'What' as label, item as value, true as required from supplies where id = $id;
select 'room' as name, 'Room' as label, room as value,
  (select list(distinct room order by room) from supplies) as options from supplies where id = $id;
select 'amount' as name, 'How many' as label, 'number' as kind, amount as value from supplies where id = $id;
select 'bought' as name, 'Bought' as label, 'checkbox' as kind, bought = 1 as value from supplies where id = $id;
