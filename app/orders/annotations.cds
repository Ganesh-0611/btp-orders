using DeveloperService as service from '../../srv/developer-service';
using from '../common';

// ═══════════════════ Manage BTP Orders (developer app) ═══════════════════

annotate service.Orders with @(
  UI.HeaderInfo         : {
    TypeName      : 'Order',
    TypeNamePlural: 'Orders',
    Title         : {Value: orderNumber},
    Description   : {Value: description}
  },

  // Edit/Delete buttons are hidden once the order is locked (submitted, completed, withdrawn)
  UI.UpdateHidden       : editLocked,
  UI.DeleteHidden       : editLocked,

  UI.SelectionFields    : [
    orderNumber,
    status_code,
    orderType_code,
    soldToParty_code,
    shipToStream_code,
    requestedDeliveryDate,
    createdBy
  ],

  UI.LineItem           : [
    {
      $Type : 'UI.DataFieldForAction',
      Action: 'DeveloperService.EntityContainer/draftOrderFromText',
      Label : 'Draft with AI'
    },
    {Value: orderNumber},
    {Value: description},
    {Value: orderType_code},
    {Value: soldToParty_code},
    {Value: shipToStream_code, ![@UI.Importance]: #High},
    {
      Value                    : status_code,
      ![@UI.Importance]        : #High,
      Criticality              : status.criticality,
      CriticalityRepresentation: #WithoutIcon
    },
    {Value: requestedDeliveryDate, ![@UI.Importance]: #High},
    {Value: progress, ![@UI.Importance]: #High, Label: 'Items Delivered'},
    {Value: createdAt},
    {Value: submittedAt}
  ],

  UI.PresentationVariant: {
    SortOrder     : [{Property: createdAt, Descending: true}],
    Visualizations: ['@UI.LineItem']
  },

  // Header buttons on the object page; each is only enabled when its flag allows it
  UI.Identification     : [
    {$Type: 'UI.DataFieldForAction', Action: 'DeveloperService.submit', Label: 'Submit'},
    {$Type: 'UI.DataFieldForAction', Action: 'DeveloperService.resubmit', Label: 'Resubmit'},
    {$Type: 'UI.DataFieldForAction', Action: 'DeveloperService.withdraw', Label: 'Withdraw'}
  ],

  UI.HeaderFacets       : [
    {$Type: 'UI.ReferenceFacet', Target: '@UI.DataPoint#Status'},
    {$Type: 'UI.ReferenceFacet', Target: '@UI.DataPoint#Progress'},
    {$Type: 'UI.ReferenceFacet', Target: '@UI.DataPoint#Open'}
  ],
  UI.DataPoint #Status  : {Value: status_code, Title: 'Status', Criticality: status.criticality},
  UI.DataPoint #Progress: {Value: progress, ![@UI.Importance]: #High, Title: 'Items Delivered'},
  UI.DataPoint #Open    : {Value: openItemCount, ![@UI.Importance]: #High, Title: 'Open Items'},

  UI.FieldGroup #General: {Data: [
    {Value: description},
    {Value: orderType_code},
    {Value: soldToParty_code},
    {Value: shipToStream_code, ![@UI.Importance]: #High},
    {Value: requestedDeliveryDate, ![@UI.Importance]: #High}
  ]},
  UI.FieldGroup #Summary: {Data: [
    {Value: status_code, Criticality: status.criticality},
    {Value: itemCount, ![@UI.Importance]: #High},
    {Value: deliveredCount},
    {Value: rejectedCount},
    {Value: openItemCount, ![@UI.Importance]: #High},
    {Value: submittedAt}
  ]},
  UI.FieldGroup #Audit  : {Data: [
    {Value: createdBy},
    {Value: createdAt},
    {Value: modifiedBy},
    {Value: modifiedAt}
  ]},

  UI.Facets             : [
    {$Type: 'UI.ReferenceFacet', ID: 'General', Label: 'General Information', Target: '@UI.FieldGroup#General'},
    {$Type: 'UI.ReferenceFacet', ID: 'Items', Label: 'Items', Target: 'items/@UI.LineItem'},
    {$Type: 'UI.ReferenceFacet', ID: 'Summary', Label: 'Processing Summary', Target: '@UI.FieldGroup#Summary'},
    {$Type: 'UI.ReferenceFacet', ID: 'Deliveries', Label: 'Deliveries', Target: 'deliveries/@UI.LineItem'},
    {$Type: 'UI.ReferenceFacet', ID: 'Audit', Label: 'Audit Information', Target: '@UI.FieldGroup#Audit'}
  ]
);

// Header fields: editable only while the order is a draft (7 = mandatory, 1 = read-only)
annotate service.Orders with {
  description           @Common.FieldControl: headerFieldControl;
  orderType             @Common.FieldControl: headerFieldControl;
  soldToParty           @Common.FieldControl: headerFieldControl;
  shipToStream          @Common.FieldControl: headerFieldControl;
  requestedDeliveryDate @Common.FieldControl: headerFieldControl;
};

annotate service.OrderItems with @(
  UI.HeaderInfo         : {
    TypeName      : 'Item',
    TypeNamePlural: 'Items',
    Title         : {Value: itemType.name},
    Description   : {Value: itemNumber}
  },
  UI.LineItem           : [
    {
      $Type : 'UI.DataFieldForAction',
      Action: 'DeveloperService.withdrawItem',
      Label : 'Withdraw Item'
    },
    {Value: itemNumber},
    {Value: itemType_code, ![@UI.Importance]: #High},
    {
      Value                    : status_code,
      ![@UI.Importance]        : #High,
      Criticality              : status.criticality,
      CriticalityRepresentation: #WithoutIcon
    },
    {Value: repository},
    {Value: sourceBranch},
    {Value: targetBranch},
    {Value: transportPackage},
    {Value: targetSystem},
    {Value: accessScope},
    {Value: reviewScope},
    {Value: rejectionReason_code},
    {Value: rejectionComment}
  ],
  UI.PresentationVariant: {
    SortOrder     : [{Property: itemNumber}],
    Visualizations: ['@UI.LineItem']
  },
  UI.FieldGroup #Details: {Data: [
    {Value: itemType_code, ![@UI.Importance]: #High},
    {Value: repository},
    {Value: sourceBranch},
    {Value: targetBranch},
    {Value: transportPackage},
    {Value: targetSystem},
    {Value: accessScope},
    {Value: reviewScope},
    {Value: notes}
  ]},
  UI.FieldGroup #Status : {Data: [
    {Value: status_code, Criticality: status.criticality},
    {Value: rejectionReason_code},
    {Value: rejectionComment},
    {Value: rejectedAt}
  ]},
  UI.Facets             : [
    {$Type: 'UI.ReferenceFacet', Label: 'Required Details', Target: '@UI.FieldGroup#Details'},
    {$Type: 'UI.ReferenceFacet', Label: 'Status', Target: '@UI.FieldGroup#Status'}
  ]
);

// Item fields: editable only for new and rejected items (3 = optional, 1 = read-only)
annotate service.OrderItems with {
  itemType         @Common.FieldControl: fieldControl;
  repository       @Common.FieldControl: fieldControl;
  sourceBranch     @Common.FieldControl: fieldControl;
  targetBranch     @Common.FieldControl: fieldControl;
  transportPackage @Common.FieldControl: fieldControl;
  targetSystem     @Common.FieldControl: fieldControl;
  accessScope      @Common.FieldControl: fieldControl;
  reviewScope      @Common.FieldControl: fieldControl;
  notes            @Common.FieldControl: fieldControl;
};

annotate service.Deliveries with @(UI.LineItem: [
  {Value: deliveryNumber},
  {Value: deliveredBy, ![@UI.Importance]: #High},
  {Value: deliveredAt, ![@UI.Importance]: #High},
  {Value: itemCount, ![@UI.Importance]: #High},
  {Value: status}
]);

annotate service.draftOrderFromText with (
  text @title: 'Describe your request' @UI.MultiLineText
);
