namespace btp.orders;

using {
  cuid,
  managed,
  sap.common.CodeList
} from '@sap/cds/common';

// ─────────────────────────── Code lists ───────────────────────────

entity OrderStatus : CodeList {
  key code        : String(20); // DRAFT, SUBMITTED, PARTIAL, CORRECTION, COMPLETED, WITHDRAWN
      criticality : Integer; // 0 neutral, 1 red, 2 orange, 3 green, 5 blue
}

entity ItemStatus : CodeList {
  key code        : String(20); // NEW, SUBMITTED, DELIVERED, REJECTED, WITHDRAWN
      criticality : Integer;
}

entity ItemTypes : CodeList {
  key code : String(20); // MERGE, GET_ACCESS, REVIEW, TR_GENERATION
}

entity RejectionReasons : CodeList {
  key code : String(10);
}

entity OrderTypes : CodeList {
  key code : String(10); // STD, EMG
}

// ───────────── Master data (replicated from the mocked S/4 service) ─────────────

entity Developers { // Sold-To Party
  key code   : String(20);
      name   : String(100);
      email  : String(255);
      userId : String(100); // login user that belongs to this developer
}

entity Streams { // Ship-To Stream
  key code : String(20);
      name : String(100);
}

// ─────────────────────── Orders (Manage BTP Orders) ───────────────────────

@assert.unique: {orderNumber: [orderNumber]}
entity Orders : cuid, managed {
  orderNumber           : String(20);
  description           : String(255) @mandatory;
  orderType             : Association to OrderTypes @mandatory  @assert.target;
  soldToParty           : Association to Developers @mandatory  @assert.target;
  shipToStream          : Association to Streams @mandatory     @assert.target;
  requestedDeliveryDate : Date @mandatory;
  status                : Association to OrderStatus default 'DRAFT';
  submittedAt           : Timestamp;
  items                 : Composition of many OrderItems
                            on items.order = $self;
  deliveries            : Association to many Deliveries
                            on deliveries.referenceOrder = $self;

  // Processing summary, maintained by the backend whenever item states change
  itemCount             : Integer default 0;
  deliveredCount        : Integer default 0;
  rejectedCount         : Integer default 0;
  openItemCount         : Integer default 0;
  progress              : String(10); // e.g. "1/3"

  aiSummary             : LargeString; // AI-generated summary for administrators

  // UI control flags, maintained by the backend
  editLocked            : Boolean default false; // hides Edit when true
  canSubmit             : Boolean default false;
  canResubmit           : Boolean default false;
  canWithdraw           : Boolean default false;
  headerFieldControl    : Integer default 7; // 7 mandatory/editable, 1 read-only
}

entity OrderItems : cuid, managed {
  order            : Association to Orders;
  itemNumber       : Integer;
  itemType         : Association to ItemTypes @mandatory  @assert.target;
  status           : Association to ItemStatus default 'NEW';

  // Required details, structured per item type
  repository       : String(255); // MERGE
  sourceBranch     : String(100); // MERGE
  targetBranch     : String(100); // MERGE
  transportPackage : String(40); //  TR_GENERATION
  targetSystem     : String(20); //  TR_GENERATION
  accessScope      : String(255); // GET_ACCESS
  reviewScope      : String(255); // REVIEW
  notes            : LargeString;

  rejectionReason  : Association to RejectionReasons;
  rejectionComment : String(500);
  rejectedAt       : Timestamp;

  // AI triage (recommendation only; an administrator decides)
  aiRecommendation : String(20); // DELIVER or REJECT
  aiReasonCode     : String(10);
  aiExplanation    : String(1000);

  fieldControl     : Integer default 3; // 3 editable, 1 read-only
  canWithdraw      : Boolean default false;

  deliveryItem     : Association to one DeliveryItems
                       on deliveryItem.referenceOrderItem = $self;
}

// ──────────────────── Deliveries (Manage BTP Deliveries) ────────────────────

@assert.unique: {deliveryNumber: [deliveryNumber]}
entity Deliveries : cuid, managed {
  deliveryNumber : String(20);
  referenceOrder : Association to Orders @mandatory  @assert.target;
  deliveredBy    : String(255);
  deliveredAt    : Timestamp;
  status         : String(20) default 'DRAFT'; // DRAFT while being created, COMPLETED once saved
  items          : Composition of many DeliveryItems
                     on items.delivery = $self;
  itemCount      : Integer default 0;
}

@assert.unique: {orderItem: [referenceOrderItem]} // an order item can be delivered only once
entity DeliveryItems : cuid, managed {
  delivery           : Association to Deliveries;
  itemNumber         : Integer;
  referenceOrderItem : Association to OrderItems @mandatory;
  executionNotes     : String(1000);
  trNumber           : String(20); // e.g. generated transport request number
}
