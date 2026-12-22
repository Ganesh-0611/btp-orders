using btp.orders as db from '../db/schema';

/**
 * Service for developers: create, edit (draft), submit, correct and withdraw orders.
 * Developers only see orders they created (instance-based authorization).
 */
@path    : 'orders'
@requires: 'Developer'
service DeveloperService {

  @odata.draft.enabled
  @restrict: [{
    grant: '*',
    to   : 'Developer',
    where: 'createdBy = $user'
  }]
  entity Orders        as projection on db.Orders
    actions {
      @Core.OperationAvailable: {$edmJson: {$And: [{$Path: 'in/canSubmit'}, {$Path: 'in/IsActiveEntity'}]}}
      @Common.SideEffects     : {TargetEntities: ['in/items']}
      action submit()   returns Orders;

      @Core.OperationAvailable: {$edmJson: {$And: [{$Path: 'in/canResubmit'}, {$Path: 'in/IsActiveEntity'}]}}
      @Common.SideEffects     : {TargetEntities: ['in/items']}
      action resubmit() returns Orders;

      @Core.OperationAvailable: {$edmJson: {$And: [{$Path: 'in/canWithdraw'}, {$Path: 'in/IsActiveEntity'}]}}
      @Common.SideEffects     : {TargetEntities: ['in/items']}
      action withdraw() returns Orders;

      /** AI: turn a plain-English request into a saved order in status Draft */
      @cds.odata.bindingparameter.collection
      @Common.SideEffects: {TargetEntities: ['/DeveloperService.EntityContainer/Orders']}
      action draftOrderFromText(text : String(2000)) returns Orders;
    };


  entity OrderItems    as projection on db.OrderItems
    excluding {
      aiRecommendation, aiReasonCode, aiExplanation
    }
    actions {
      @Core.OperationAvailable: {$edmJson: {$And: [{$Path: 'in/canWithdraw'}, {$Path: 'in/IsActiveEntity'}]}}
      @Common.SideEffects     : {TargetEntities: ['in/order']}
      action withdrawItem() returns OrderItems;
    };

  @readonly entity Deliveries    as projection on db.Deliveries;
  @readonly entity DeliveryItems as projection on db.DeliveryItems;

  @readonly entity Developers    as projection on db.Developers;
  @readonly entity Streams       as projection on db.Streams;
  @readonly entity OrderTypes    as projection on db.OrderTypes;
  @readonly entity ItemTypes     as projection on db.ItemTypes;
  @readonly entity OrderStatus   as projection on db.OrderStatus;
  @readonly entity ItemStatus    as projection on db.ItemStatus;
  @readonly entity RejectionReasons as projection on db.RejectionReasons;
}

// Fields maintained only by the backend: the UI may read but never write them
annotate DeveloperService.Orders with {
  orderNumber        @readonly;
  status             @readonly;
  submittedAt        @readonly;
  itemCount          @readonly;
  deliveredCount     @readonly;
  rejectedCount      @readonly;
  openItemCount      @readonly;
  progress           @readonly;
  editLocked         @readonly;
  canSubmit          @readonly;
  canResubmit        @readonly;
  canWithdraw        @readonly;
  headerFieldControl @readonly;
  aiSummary          @readonly;
};

annotate DeveloperService.OrderItems with {
  itemNumber       @readonly;
  status           @readonly;
  rejectionReason  @readonly;
  rejectionComment @readonly;
  rejectedAt       @readonly;
  fieldControl     @readonly;
  canWithdraw      @readonly;
};
