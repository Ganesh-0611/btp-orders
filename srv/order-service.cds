using btp.orders as db from '../db/schema';

service OrderService {
  entity Orders           as projection on db.Orders;
  entity OrderItems       as projection on db.OrderItems;
  entity Deliveries       as projection on db.Deliveries;
  entity Developers       as projection on db.Developers;
  entity Streams          as projection on db.Streams;
  entity OrderTypes       as projection on db.OrderTypes;
  entity ItemTypes        as projection on db.ItemTypes;
  entity OrderStatus      as projection on db.OrderStatus;
}