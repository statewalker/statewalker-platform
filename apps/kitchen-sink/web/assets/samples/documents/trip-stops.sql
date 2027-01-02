-- Where we stopped, all or those of one kind: food, shop, ticket.
-- The map "trip" draws the answer; its Layers say which kind.
select name, kind, time, euros, longitude, latitude
from "trip-stops"
where $kind is null or kind = $kind
order by time
