# User manual

What you see depends on your roles. If a button or menu entry is missing, ask
your administrator for access. Your organization may also have switched a module
off.

## Your account

**Sign in.** Enter your Organization ID, email address and password. The
Organization ID is the short name of your organization, such as
`demo-organization`.

**Create an organization.** On the sign-in page choose **Create an
organization**. Enter its name, an Organization ID and your details. Open the link
in the email you receive, then sign in. You become its administrator. This needs
email to be configured on the server.

**Accept an invitation.** Open the link you were given and choose a password. The
link works once, for 7 days.

**Forgot your password.** Choose **Forgot your password?** on the sign-in page.
The emailed link works once, for 30 minutes. If email is not configured, ask your
administrator for a password reset link.

**Change your password or end a session.** Open the menu with your name and choose
**Account security**. Sign out any session you do not recognize, or use **Sign out
all others**.

A password needs at least 10 characters with a capital letter, a number and a
special character.

## Long lists

Lists show 20 entries at a time; use **Previous** and **Next** below them. Once a
list has more than one page, a search box appears above it. It looks through all
pages, and several words narrow the result. Where you choose a customer, product,
supplier or employee from more than 100, a search box above the choice finds the
others.

## Search

Type at least two characters in the box at the top, or press **Ctrl+K** (**⌘K** on
a Mac) first. It finds customers, employees, products, suppliers, quotations,
orders and invoices in the areas you have access to, by name, number, code or
email. Choose a result with the mouse, or with the arrow keys and Enter, to open
it in its list.

## Import records

On **Import** you can add many customers, products, employees or suppliers at once.

1. Choose what to import, and **Download template** for a file with the right
   columns. Fill it in with a spreadsheet program and save it as **CSV UTF-8**.
2. Choose the file. Nothing is saved yet: you see the first rows, and what is
   wrong in which row.
3. Choose **Import**. Rows with errors are left out and listed. Correct them in
   the file and import it again; rows that are already there are not added twice.

Categories, branches, departments and designations must exist before you import
records that name them. A file holds at most 1,000 rows. An import does not change
existing records.

## Administration

Open **Organization**, **Branches**, **Custom fields**, **Users** or **Roles** in
the menu.

### Set up the organization

On **Organization**, each section is saved on its own: profile, contact, regional
settings, tax and modules. Currency and date format apply to the whole web app.
The tax rate is added to new quotations and sales orders.

Switching off a module hides it from everyone. Its records are kept and return
when you switch it on. Sales needs CRM and Inventory; Purchasing needs Inventory.

### Add branches and departments

On **Branches** choose **Add**, for a branch or a department. The code must be unique. One that is
in use cannot be deleted; untick **Active** instead.

### Add your own fields

On **Custom fields** you decide what else to record about customers, products and
employees, such as a tax number or a blood group.

1. Choose **Add customer field**, **Add product field** or **Add employee field**.
2. Give it a name and a type: text, number, date, yes or no, or a choice from
   your own list. The type cannot be changed later.
3. Tick **Required** if new records must have it. Existing ones stay as they are.

The field then appears in the form for a new record. To fill it in for an existing
one, choose **Edit fields** next to the customer or product, or in the employee's
profile. A field that is filled in somewhere cannot be deleted; untick **Active**
to hide it and keep its values.

### Invite a user

1. On **Users** choose **Invite user**.
2. Enter name and email, and choose roles.
3. Choose **Create invitation**.
4. Copy the link and send it to the person, or email it from the same page. The
   link is shown only once; **New invitation link** makes another.

### Manage a user

Select the user in the list. You can change roles and details, and see what they
did.

| Action                  | Effect                                                            |
| ----------------------- | ----------------------------------------------------------------- |
| **Suspend**             | Signs them out and blocks sign-in until you choose **Reactivate** |
| **Deactivate**          | The same, for someone who has left. **Reactivate** undoes it      |
| **Withdraw invitation** | The link stops working                                            |
| **Password reset link** | A link with which they choose a new password                      |

You cannot change your own status, manage someone who has more access than you, or
remove the last administrator.

### Create a role

On **Roles** choose **New role**, name it in capitals such as `STORE_KEEPER`, and
tick its permissions. You can only give permissions that you have. The five system
roles cannot be changed.

## Human Resources

| Task                                | Where                                                                                     |
| ----------------------------------- | ----------------------------------------------------------------------------------------- |
| Add an employee                     | Employees tab, **Add Employee**                                                           |
| See a profile                       | Employees tab, **View**                                                                   |
| Change details, status or job title | In the profile, **Edit**                                                                  |
| Change branch or department         | In the profile; it is saved at once                                                       |
| Attach a document                   | In the profile, **Add Document**                                                          |
| Get the file of a document          | In the profile, **Download** beside the document                                          |
| Add a job title                     | Designations tab, **Add Designation**                                                     |
| Rename or deactivate a job title    | Designations tab, **Edit**. An inactive one is no longer offered                          |
| Record attendance                   | Attendance tab, **Record Attendance**. A second entry for the same day replaces the first |
| Request leave                       | Leave Requests tab, **Submit Leave Request**                                              |
| Decide on leave                     | Leave Requests tab, **Approve** or **Reject**. You cannot decide on your own              |

Yearly leave per employee is 20 annual, 12 sick and 10 casual days. Unpaid leave
has no limit. All days between start and end count, including weekends.

## CRM

1. On **Leads**, add a lead.
2. When it becomes serious, choose **Convert**. This creates a customer and a
   contact. Fill in required custom fields of the customer afterwards.
3. On **Customers & Contacts**, add further customers and contacts.
4. On **Opportunities**, add possible deals and change their stage as they
   progress.
5. On **Interactions & Follow-ups**, log calls and meetings, and schedule tasks.
   Click a follow-up to mark it done.

**Correct a record.** Choose **Edit** beside a lead, customer, contact,
opportunity or follow-up. Set a customer to inactive if you no longer work with
them. The button is there only for people who may change CRM records.

## Inventory

**Add a product.** On **Products & Categories** use **Add Product**. The reorder
level is the amount at which you are warned; 0 means never.

**Enter opening stock.** On **Adjustments & Transfers** use **Stock Adjustment**
with the reason `OPENING_STOCK` and the quantity.

**Correct stock.** Use **Stock Adjustment** with a positive or negative quantity
and a reason. Stock cannot fall below what is reserved for orders.

**Move stock.** Use **Create Stock Transfer**, then **Complete** when the goods
arrive. Stock changes only when you complete it.

**Check stock.** **Warehouses & Stock** shows what is on hand and available.
**Suppliers & Ledger** shows every movement, and is where you add suppliers.

## Sales

1. On **Quotations** create a quotation. Choose a product to add it, then the next
   one, and set quantity and price for each. An empty price means the usual one.
2. Choose the warehouse and **Convert to Order**. You can also create an order
   directly on **Sales Orders**.
3. **Confirm & Reserve** sets the stock aside. It fails if too little is
   available.
4. **Fulfill & Dispatch** takes the goods out of stock.
5. **Generate Invoice** creates the invoice.
6. On **Invoices & Payments** choose **Record Payment**, for all or part of the
   amount.

To cancel an order, choose **Cancel** before it is fulfilled. An invoice made by
mistake can be voided with **Void** while it has no payments.

**Reverse a payment** that was entered by mistake or bounced: under the invoice
open **Payments**, choose **Reverse** and give a reason. The payment stays on
record, the invoice is open for its amount again, and Finance no longer counts it.
This works the same for supplier bills. No money is moved.

Choose **PDF** next to a quotation or invoice to download it for the customer. Your
address and tax number on it come from **Organization**.

## Purchasing

1. On **Purchase Requests** create a request and choose **Submit**.
2. Someone else chooses **Approve** or **Reject**.
3. On **Purchase Orders** create an order. You may choose the approved request,
   which fills in its products.
4. **Send PO** marks it as sent. Send the order to the supplier yourself; the
   system does not.
5. **Receive Goods** adds what arrived to stock. Lower the quantities if something
   is still missing; you can receive the rest later.
6. **Record Bill** enters the supplier's bill.
7. On **Supplier Bills** choose **Pay Bill** when you have paid. The system records
   the payment; it does not move money.

A bill entered by mistake can be cancelled with **Cancel bill** while it has no
payments. You can then record it again, also with the same number.

Choose **PDF** next to a purchase order to download it for the supplier.

## Finance

**Finance** shows money that was actually received and paid. Amounts under
revenue and expenses are without tax.

- **Overview** shows revenue, expenses and profit for a period you choose. Under
  **Right now** it shows what is owed and the balance of each money account.
- **Transactions** lists everything. Payments recorded in Sales and Purchasing
  appear here by themselves; do not enter them again.
- **Unpaid invoices** lists what customers owe you and what you owe suppliers,
  the earliest due date first.
- **Accounts** holds the places where money is kept and the kinds of income and
  expense.

To start, open **Accounts**, edit **Bank** and **Cash**, and enter each
**Opening balance**.

To record income, an expense or a transfer:

1. On **Transactions** choose **Record transaction**.
2. Choose the type and fill in the form. The amount includes tax.
3. If it contains tax, enter it, or choose the button with your organization's
   tax rate to have it worked out.

A transaction cannot be changed. If it is wrong, choose **Void**, give a reason,
and record it again. A payment from Sales or Purchasing is reversed
there instead.

## Dashboard

The dashboard opens after you sign in. It shows the figures of the areas you have
access to: money, sales, stock, employees and requests waiting for approval. Choose
a figure to open its area. **Show as a table** under the chart gives the exact
amounts for each month.

## Reports

| Report               | What it lists                                                  |
| -------------------- | -------------------------------------------------------------- |
| Sales                | Sales orders                                                   |
| Purchases            | Purchase orders                                                |
| Inventory            | Stock in each warehouse now, valued at cost price              |
| Employees            | The people on the HR records                                   |
| Customers            | Customers, with what they were invoiced and have paid          |
| Revenue and Expenses | Money received and spent, without void transactions            |
| Outstanding payments | Invoices and bills not fully paid, the earliest due date first |

You see the reports of the areas you have access to.

1. Choose a report, then set the dates, branch or status you need. The totals and
   the chart follow the filters. The chart shows at most the latest 12 months, or
   the 10 largest entries; the totals always cover everything.
2. Choose **Export CSV** to save the rows you filtered for Excel or another
   spreadsheet program, or **Export PDF** to print or send them. A CSV file holds
   at most 10,000 rows and a PDF 1,000; for more, choose a shorter period.

The branch of an order is the branch of its warehouse. In the Sales report the
value counts confirmed and fulfilled orders only, and in the Purchases report
orders that were sent to the supplier.

## When something does not work

| Message or problem                             | What to do                                               |
| ---------------------------------------------- | -------------------------------------------------------- |
| You do not have the required permissions       | Ask an administrator for the role                        |
| The module is turned off for your organization | An administrator can switch it on under **Organization** |
| Too many attempts                              | Wait for the time shown, then try again                  |
| The link does not work                         | It was used, replaced or has expired. Ask for a new one  |
| A report or figure is missing                  | You need access to the area it comes from                |

## Notifications

A red dot on the bell means that something is new. Choose a notification to open the
record, or mark one or all of them as read. The bell looks for new ones every minute.

| You are told about                              | If you                                 |
| ----------------------------------------------- | -------------------------------------- |
| A leave request or purchase request to review   | May approve it, and it is not yours    |
| The answer to your leave or purchase request    | Asked for it                           |
| A new sales invoice, or a payment by a customer | May create sales invoices              |
| A new supplier bill, or a payment to a supplier | May create purchase orders and bills   |
| Low stock                                       | Are administrator or inventory manager |

You are not told about what you did yourself. For the answer to a leave request,
your account needs the same email address as your employee record.
