using btp.orders as db from '../db/schema';

// ─────────── Labels (used by both apps) ───────────

annotate db.Orders with {
  ID                    @UI.Hidden;
  orderNumber           @title: 'Order';
  description           @title: 'Description'  @UI.MultiLineText;
  orderType             @title: 'Order Type'  @Common: {Text: orderType.name, TextArrangement: #TextOnly};
  soldToParty           @title: 'Sold-To Party'  @Common: {Text: soldToParty.name, TextArrangement: #TextOnly};
  shipToStream          @title: 'Ship-To Stream'  @Common: {Text: shipToStream.name, TextArrangement: #TextFirst};
  requestedDeliveryDate @title: 'Requested Delivery Date';
  status                @title: 'Status'  @Common: {Text: status.name, TextArrangement: #TextOnly};
  submittedAt           @title: 'Submitted On';
  itemCount             @title: 'Items';
  deliveredCount        @title: 'Delivered';
  rejectedCount         @title: 'Rejected';
  openItemCount         @title: 'Open Items';
  progress              @title: 'Progress';
  aiSummary             @title: 'AI Summary'  @UI.MultiLineText;
  createdAt             @title: 'Created On';
  createdBy             @title: 'Created By';
  modifiedAt            @title: 'Changed On';
  modifiedBy            @title: 'Changed By';
  editLocked            @UI.Hidden;
  canSubmit             @UI.Hidden;
  canResubmit           @UI.Hidden;
  canWithdraw           @UI.Hidden;
  headerFieldControl    @UI.Hidden;
}

annotate db.OrderItems with {
  ID               @UI.Hidden;
  order            @UI.Hidden;
  itemNumber       @title: 'Item';
  itemType         @title: 'Item Type'  @Common: {Text: itemType.name, TextArrangement: #TextOnly};
  status           @title: 'Status'  @Common: {Text: status.name, TextArrangement: #TextOnly};
  repository       @title: 'Repository';
  sourceBranch     @title: 'Source Branch';
  targetBranch     @title: 'Target Branch';
  transportPackage @title: 'Transport Package';
  targetSystem     @title: 'Target System';
  accessScope      @title: 'Access Scope';
  reviewScope      @title: 'Review Scope';
  notes            @title: 'Notes'  @UI.MultiLineText;
  rejectionReason  @title: 'Rejection Reason'  @Common: {Text: rejectionReason.name, TextArrangement: #TextOnly};
  rejectionComment @title: 'Rejection Comment';
  rejectedAt       @title: 'Rejected On';
  aiRecommendation @title: 'AI Recommendation';
  aiReasonCode     @title: 'AI Reason';
  aiExplanation    @title: 'AI Explanation';
  fieldControl     @UI.Hidden;
  canWithdraw      @UI.Hidden;
}

annotate db.Deliveries with {
  ID             @UI.Hidden;
  deliveryNumber @title: 'Delivery';
  referenceOrder @title: 'Reference Order'  @Common: {Text: referenceOrder.orderNumber, TextArrangement: #TextOnly};
  deliveredBy    @title: 'Delivered By';
  deliveredAt    @title: 'Delivered On';
  status         @title: 'Status';
  itemCount      @title: 'Items';
  createdAt      @title: 'Created On';
  createdBy      @title: 'Created By';
}

annotate db.DeliveryItems with {
  ID                 @UI.Hidden;
  delivery           @UI.Hidden;
  itemNumber         @title: 'Item';
  referenceOrderItem @title: 'Order Item';
  executionNotes     @title: 'Execution Notes'  @UI.MultiLineText;
  trNumber           @title: 'TR Number';
}

annotate db.Developers with {
  code   @title: 'Developer'  @Common: {Text: name, TextArrangement: #TextFirst};
  name   @title: 'Name';
  email  @title: 'E-Mail';
  userId @title: 'User';
}

annotate db.Streams with {
  code @title: 'Stream'  @Common: {Text: name, TextArrangement: #TextFirst};
  name @title: 'Stream Name';
}

// Value helps for master data (code lists get theirs automatically from sap.common.CodeList)
annotate db.Developers with @cds.odata.valuelist;
annotate db.Streams with @cds.odata.valuelist;
