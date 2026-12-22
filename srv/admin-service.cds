using btp.orders as db from '../db/schema';

/**
 * Service for administrators: work through submitted items, create deliveries,
 * reject items with reasons, and use AI triage as decision support.
 */
@path    : 'admin'
@requires: 'Administrator'
service AdminService {

  /** All orders (read-only) for navigation from deliveries */
  @readonly
  @cds.redirection.target
  entity Orders           as projection on db.Orders {
    *,
    items : redirected to OrderItems
  } actions {
    @Common.SideEffects: {TargetProperties: ['in/aiSummary']}
    action generateSummary() returns Orders;

    @Common.SideEffects: {TargetEntities: ['in/items']}
    action runTriage()       returns Orders;
  };

  /** Worklist: only orders with at least one Submitted item */
  @readonly
  entity Worklist         as projection on db.Orders {
    *,
    items      : redirected to OrderItems on items.order.ID = ID,
    deliveries : redirected to Deliveries on deliveries.referenceOrder.ID = ID
  } where status.code in ('SUBMITTED', 'PARTIAL') actions {
    @Common.SideEffects: {TargetProperties: ['in/aiSummary']}
    action generateSummary() returns Worklist;

    @Common.SideEffects: {TargetEntities: ['in/items']}
    action runTriage()       returns Worklist;
  };

  @readonly
  @cds.redirection.target
  entity OrderItems       as projection on db.OrderItems {
    *,
    order : redirected to Orders
  } actions {
    @Core.OperationAvailable: {$edmJson: {$Eq: [{$Path: 'in/status_code'}, 'SUBMITTED']}}
    @Common.SideEffects     : {
      TargetProperties: ['in/status_code', 'in/rejectionReason_code', 'in/rejectionComment', 'in/rejectedAt'],
      TargetEntities  : ['in/order', '/AdminService.EntityContainer/Worklist']
    }
    action rejectItem(
      @mandatory  @Common.ValueListWithFixedValues
      @Common.ValueList: {CollectionPath: 'RejectionReasons', Parameters: [{
        $Type            : 'Common.ValueListParameterInOut',
        LocalDataProperty: reason,
        ValueListProperty: 'code'
      }]}
      reason  : String(10),
      comment : String(500)
    )                        returns OrderItems;

    @Core.OperationAvailable: {$edmJson: {$Eq: [{$Path: 'in/aiRecommendation'}, 'REJECT']}}
    @Common.SideEffects     : {
      TargetProperties: ['in/status_code', 'in/rejectionReason_code', 'in/rejectionComment', 'in/rejectedAt'],
      TargetEntities  : ['in/order', '/AdminService.EntityContainer/Worklist']
    }
    action acceptAiRejection() returns OrderItems;
  };

  /** Order items that can still be delivered (value help for delivery items) */
  @readonly
  entity DeliverableItems as projection on db.OrderItems {
    key ID,
        order.ID          as order_ID,
        order.orderNumber as orderNumber,
        itemNumber,
        itemType.name     as itemTypeName,
        repository,
        transportPackage,
        accessScope,
        reviewScope
  } where status.code = 'SUBMITTED';

  @odata.draft.enabled
  entity Deliveries       as projection on db.Deliveries actions {
    @Common.SideEffects: {TargetEntities: ['in/items']}
    action fillOpenItems() returns Deliveries;
  };

  entity DeliveryItems    as projection on db.DeliveryItems;

  @readonly entity Developers       as projection on db.Developers;
  @readonly entity Streams          as projection on db.Streams;
  @readonly entity OrderTypes       as projection on db.OrderTypes;
  @readonly entity ItemTypes        as projection on db.ItemTypes;
  @readonly entity OrderStatus      as projection on db.OrderStatus;
  @readonly entity ItemStatus       as projection on db.ItemStatus;
  @readonly entity RejectionReasons as projection on db.RejectionReasons;

  /** Pull developers and streams from the (mocked) S/4 master-data API */
  action syncMasterData() returns String;
}

annotate AdminService.Deliveries with {
  deliveryNumber @readonly;
  deliveredBy    @readonly;
  deliveredAt    @readonly;
  status         @readonly;
  itemCount      @readonly;
};

annotate AdminService.DeliveryItems with {
  itemNumber @readonly;
};
