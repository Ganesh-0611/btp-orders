using AdminService as service from '../../srv/admin-service';
using from '../common';

// ═══════════════════ Manage BTP Deliveries (administrator app) ═══════════════════

// ─── Tab 1: Deliveries ───
annotate service.Deliveries with @(
  UI.HeaderInfo         : {
    TypeName      : 'Delivery',
    TypeNamePlural: 'Deliveries',
    Title         : {Value: deliveryNumber},
    Description   : {Value: referenceOrder.description}
  },
  UI.SelectionFields    : [
    deliveryNumber,
    referenceOrder_ID,
    deliveredBy,
    deliveredAt
  ],
  UI.LineItem           : [
    {Value: deliveryNumber},
    {Value: referenceOrder_ID},
    {Value: referenceOrder.soldToParty_code, Label: 'Sold-To Party'},
    {Value: referenceOrder.shipToStream_code, Label: 'Stream'},
    {Value: itemCount, ![@UI.Importance]: #High},
    {Value: deliveredBy, ![@UI.Importance]: #High},
    {Value: deliveredAt, ![@UI.Importance]: #High},
    {Value: status},
    {Value: referenceOrder.orderType_code, Label: 'Order Type'}
  ],
  UI.PresentationVariant: {
    SortOrder     : [{Property: deliveredAt, Descending: true}],
    Visualizations: ['@UI.LineItem']
  },
  UI.Identification     : [{$Type: 'UI.DataFieldForAction', Action: 'AdminService.fillOpenItems', Label: 'Add All Open Items'}],
  UI.FieldGroup #General: {Data: [
    {Value: referenceOrder_ID},
    {Value: deliveredBy, ![@UI.Importance]: #High},
    {Value: deliveredAt, ![@UI.Importance]: #High},
    {Value: status},
    {Value: itemCount, ![@UI.Importance]: #High}
  ]},
  UI.Facets             : [
    {$Type: 'UI.ReferenceFacet', Label: 'General Information', Target: '@UI.FieldGroup#General'},
    {$Type: 'UI.ReferenceFacet', Label: 'Delivered Items', Target: 'items/@UI.LineItem'}
  ]
);

// Reference order: only orders that still have open items can be chosen
annotate service.Deliveries with {
  referenceOrder @Common.ValueList: {
    CollectionPath: 'Worklist',
    Parameters    : [
      {$Type: 'Common.ValueListParameterInOut', LocalDataProperty: referenceOrder_ID, ValueListProperty: 'ID'},
      {$Type: 'Common.ValueListParameterDisplayOnly', ValueListProperty: 'orderNumber'},
      {$Type: 'Common.ValueListParameterDisplayOnly', ValueListProperty: 'description'},
      {$Type: 'Common.ValueListParameterDisplayOnly', ValueListProperty: 'openItemCount'}
    ]
  };
};

annotate service.DeliveryItems with @(
  UI.LineItem: [
    {Value: itemNumber},
    {Value: referenceOrderItem_ID},
    {Value: trNumber},
    {Value: executionNotes}
  ]
);

// Order item value help: only items that can still be delivered
annotate service.DeliveryItems with {
  referenceOrderItem @Common: {
    Text           : referenceOrderItem.itemNumber,
    TextArrangement: #TextOnly,
    ValueList      : {
      CollectionPath: 'DeliverableItems',
      Parameters    : [
        {$Type: 'Common.ValueListParameterInOut', LocalDataProperty: referenceOrderItem_ID, ValueListProperty: 'ID'},
        {$Type: 'Common.ValueListParameterDisplayOnly', ValueListProperty: 'orderNumber'},
        {$Type: 'Common.ValueListParameterDisplayOnly', ValueListProperty: 'itemNumber'},
        {$Type: 'Common.ValueListParameterDisplayOnly', ValueListProperty: 'itemTypeName'},
        {$Type: 'Common.ValueListParameterDisplayOnly', ValueListProperty: 'transportPackage'},
        {$Type: 'Common.ValueListParameterDisplayOnly', ValueListProperty: 'repository'}
      ]
    }
  };
};

annotate service.DeliverableItems with {
  ID           @UI.Hidden;
  order_ID     @UI.Hidden;
  orderNumber  @title: 'Order';
  itemNumber   @title: 'Item';
  itemTypeName @title: 'Item Type';
};

// ─── Tab 2: Worklist (orders with open items) ───
annotate service.Worklist with @(
  UI.HeaderInfo         : {
    TypeName      : 'Open Order',
    TypeNamePlural: 'Open Orders',
    Title         : {Value: orderNumber},
    Description   : {Value: description}
  },
  UI.SelectionFields    : [
    orderNumber,
    orderType_code,
    soldToParty_code,
    shipToStream_code
  ],
  UI.LineItem           : [
    {Value: orderNumber},
    {Value: description},
    {Value: orderType_code},
    {Value: soldToParty_code},
    {Value: shipToStream_code, ![@UI.Importance]: #High},
    {
      Value            : status_code,
      ![@UI.Importance]: #High,
      Criticality      : status.criticality
    },
    {Value: openItemCount, ![@UI.Importance]: #High},
    {Value: submittedAt, Label: 'Oldest Submission'}
  ],
  UI.PresentationVariant: {
    SortOrder     : [{Property: submittedAt}],
    Visualizations: ['@UI.LineItem']
  }
);

// ─── Tab titles ───
annotate service.Deliveries with @UI.SelectionPresentationVariant #Tab: {
  Text               : 'Deliveries',
  SelectionVariant   : {SelectOptions: []},
  PresentationVariant: {
    SortOrder     : [{Property: deliveredAt, Descending: true}],
    Visualizations: ['@UI.LineItem']
  }
};
annotate service.Worklist with @UI.SelectionPresentationVariant #Tab: {
  Text               : 'Open Orders (Worklist)',
  SelectionVariant   : {SelectOptions: []},
  PresentationVariant: {
    SortOrder     : [{Property: submittedAt}],
    Visualizations: ['@UI.LineItem']
  }
};

// ─── Worklist object page: process one order's open items ───
annotate service.Worklist with @(
  UI.Identification     : [
    {$Type: 'UI.DataFieldForAction', Action: 'AdminService.runTriage', Label: 'AI Triage'},
    {$Type: 'UI.DataFieldForAction', Action: 'AdminService.generateSummary', Label: 'AI Summary'}
  ],
  UI.HeaderFacets       : [
    {$Type: 'UI.ReferenceFacet', Target: '@UI.DataPoint#Status'},
    {$Type: 'UI.ReferenceFacet', Target: '@UI.DataPoint#Open'}
  ],
  UI.DataPoint #Status  : {Value: status_code, Title: 'Status', Criticality: status.criticality},
  UI.DataPoint #Open    : {Value: openItemCount, Title: 'Open Items'},
  UI.FieldGroup #General: {Data: [
    {Value: orderType_code},
    {Value: soldToParty_code},
    {Value: shipToStream_code},
    {Value: requestedDeliveryDate},
    {Value: submittedAt},
    {Value: progress}
  ]},
  UI.FieldGroup #AI     : {Data: [{Value: aiSummary}]},
  UI.Facets             : [
    {$Type: 'UI.ReferenceFacet', Label: 'General Information', Target: '@UI.FieldGroup#General'},
    {$Type: 'UI.ReferenceFacet', Label: 'AI Summary', Target: '@UI.FieldGroup#AI'},
    {$Type: 'UI.ReferenceFacet', Label: 'Items', Target: 'items/@UI.LineItem'},
    {$Type: 'UI.ReferenceFacet', Label: 'Deliveries', Target: 'deliveries/@UI.LineItem'}
  ]
);

// ─── Order object page (opened from a delivery) ───
annotate service.Orders with @(
  UI.HeaderInfo         : {
    TypeName      : 'Order',
    TypeNamePlural: 'Orders',
    Title         : {Value: orderNumber},
    Description   : {Value: description}
  },
  UI.Identification     : [
    {$Type: 'UI.DataFieldForAction', Action: 'AdminService.runTriage', Label: 'AI Triage'},
    {$Type: 'UI.DataFieldForAction', Action: 'AdminService.generateSummary', Label: 'AI Summary'}
  ],
  UI.HeaderFacets       : [
    {$Type: 'UI.ReferenceFacet', Target: '@UI.DataPoint#Status'},
    {$Type: 'UI.ReferenceFacet', Target: '@UI.DataPoint#Open'}
  ],
  UI.DataPoint #Status  : {Value: status_code, Title: 'Status', Criticality: status.criticality},
  UI.DataPoint #Open    : {Value: openItemCount, ![@UI.Importance]: #High, Title: 'Open Items'},
  UI.FieldGroup #General: {Data: [
    {Value: orderType_code},
    {Value: soldToParty_code},
    {Value: shipToStream_code, ![@UI.Importance]: #High},
    {Value: requestedDeliveryDate, ![@UI.Importance]: #High},
    {Value: submittedAt},
    {Value: progress, ![@UI.Importance]: #High}
  ]},
  UI.FieldGroup #AI     : {Data: [{Value: aiSummary}]},
  UI.Facets             : [
    {$Type: 'UI.ReferenceFacet', Label: 'General Information', Target: '@UI.FieldGroup#General'},
    {$Type: 'UI.ReferenceFacet', Label: 'AI Summary', Target: '@UI.FieldGroup#AI'},
    {$Type: 'UI.ReferenceFacet', Label: 'Items', Target: 'items/@UI.LineItem'},
    {$Type: 'UI.ReferenceFacet', Label: 'Deliveries', Target: 'deliveries/@UI.LineItem'}
  ]
);

annotate service.OrderItems with @(UI.LineItem: [
  {$Type: 'UI.DataFieldForAction', Action: 'AdminService.rejectItem', Label: 'Reject'},
  {$Type: 'UI.DataFieldForAction', Action: 'AdminService.acceptAiRejection', Label: 'Accept AI Rejection'},
  {Value: itemNumber},
  {Value: itemType_code},
  {Value: status_code, ![@UI.Importance]: #High, Criticality: status.criticality},
  {Value: repository},
  {Value: sourceBranch},
  {Value: targetBranch},
  {Value: transportPackage},
  {Value: targetSystem},
  {Value: accessScope},
  {Value: reviewScope},
  {Value: aiRecommendation, ![@UI.Importance]: #High},
  {Value: aiExplanation},
  {Value: rejectionReason_code}
]);
