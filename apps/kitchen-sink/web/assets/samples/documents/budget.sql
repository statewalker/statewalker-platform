-- A page made of queries: Show as a Page, in this file's menu. They ask the Excel files beside it.
select 'title' as component, 'What the cabin costs' as contents;

select 'choice' as component, 'item' as name, 'Work' as label;
select 'All' as value
union all (select Item from Budget where Item <> 'Total' order by Item);

select 'number' as component, title, value, '€' as unit
from (
  select sum(Planned) as "Planned", sum(Spent) as "Spent", sum("Left") as "Left"
  from Budget where Item <> 'Total' and $item in ('All', Item)
) unpivot (value for title in ("Planned", "Spent", "Left"));

select 'chart' as component, 'Planned and spent, €' as title, 'bar' as kind;
select Item, Planned, Spent
from Budget where Item <> 'Total' and $item in ('All', Item);

select 'table' as component, 'Payments' as title;
from Payments;

select 'link' as component;
select 'The offer for the roof' as title, 'roof-offer.docx' as link;
