namespace btp.orders;

using { cuid, managed, sap.common.CodeList } from '@sap/cds/common';

// ─────────── Code lists (fixed value lists) ───────────

entity OrderStatus : CodeList {
  key code        : String(20);   // DRAFT, SUBMITTED, CORRECTION, PARTIAL, COMPLETED, WITHDRAWN
      criticality : Integer;      // badge colour in Fiori: 0 neutral, 1 red, 2 orange, 3 green, 5 blue
}

entity ItemStatus : CodeList {
  key code        : String(20);   // NEW, SUBMITTED, DELIVERED, REJECTED, WITHDRAWN
      criticality : Integer;
}

entity ItemTypes : CodeList {
  key code : String(20);          // MERGE, GET_ACCESS, REVIEW, TR_GENERATION
}

entity RejectionReasons : CodeList {
  key code : String(10);
}

// ─────────── Master data (mocked S/4 for now) ───────────

entity OrderTypes : CodeList {
  key code : String(10);          // STD, EMG
}

entity Developers {               // Sold-To Party
  key code  : String(20);
      name  : String(100); 
      email : String(255);
}

entity Streams {                  // Ship-To Stream
  key code : String(20);
      name : String(100);
}

// ─────────── Orders (App 1: Manage BTP Orders) ───────────

@assert.unique: { orderNumber: [orderNumber] }
entity Orders : cuid, managed {
  orderNumber           : String(20);
  description           : String(255) @mandatory;
  orderType             : Association to OrderTypes @mandatory;
  soldToParty           : Association to Developers @mandatory;
  shipToStream          : Association to Streams @mandatory;
  requestedDeliveryDate : Date @mandatory;
  status                : Association to OrderStatus default 'DRAFT';
  submittedAt           : Timestamp;
  items                 : Composition of many OrderItems on items.order = $self;
  deliveries            : Association to many Deliveries on deliveries.referenceOrder = $self;
}

entity OrderItems : cuid, managed {
  order            : Association to Orders;
  itemNumber       : Integer;
  itemType         : Association to ItemTypes @mandatory;
  status           : Association to ItemStatus default 'NEW';

  repository       : String(255);    // MERGE
  sourceBranch     : String(100);    // MERGE
  targetBranch     : String(100);    // MERGE
  transportPackage : String(40);     // TR_GENERATION
  targetSystem     : String(20);     // TR_GENERATION
  accessScope      : String(255);    // GET_ACCESS
  reviewScope      : String(255);    // REVIEW
  notes            : LargeString;

  rejectionReason  : Association to RejectionReasons;
  rejectionComment : String(500);

  deliveryItem     : Association to one DeliveryItems on deliveryItem.referenceOrderItem = $self;
}

// ─────────── Deliveries (App 2: Manage BTP Deliveries) ───────────

@assert.unique: { deliveryNumber: [deliveryNumber] }
entity Deliveries : cuid, managed {
  deliveryNumber : String(20);
  referenceOrder : Association to Orders @mandatory;
  deliveredBy    : String(255);
  deliveredAt    : Timestamp;
  status         : String(20) default 'COMPLETED';
  items          : Composition of many DeliveryItems on items.delivery = $self;
}

@assert.unique: { orderItem: [referenceOrderItem] }
entity DeliveryItems : cuid, managed {
  delivery           : Association to Deliveries;
  itemNumber         : Integer;
  referenceOrderItem : Association to OrderItems @mandatory;
  executionNotes     : String(1000);
}