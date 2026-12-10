# HQ administrator

[Getting started](README.md)

Open **Overview** and choose the customer, property and period you manage. Check new requests, jobs due, overdue invoices, alerts, and the equipment’s power and connection status. HQ permissions are assigned by action and scope. A padlock in the sidebar indicates that your role lacks access to that page. If you can open a page but cannot change a record, check the record’s status and ask an HQ access administrator to check the relevant write permission.

![HQ overview with the customer, property and period filters](../assets/en-admin-overview.png)

*HQ overview with the customer, property and period filters*

## Create, offer and track a maintenance job

1. Open **Maintenance jobs** → **Jobs** and select the customer’s request by its ID. For a request taken by phone, choose **New job**, select the **Unit · required** and **Type**, then enter **Symptom · required (10–2000)**. For example, “The AC runs but no cold air comes out.” Enter one to three agreed future slots, each one to four hours. Add an optional due date or contact window if needed.
2. Choose **Save as requested** to leave a job in **Requested**, or **Next: choose delivery** to continue. On an existing request, choose **Use this time** on a future preferred slot. Agree any time outside the supplied options with the customer before booking.
3. Choose **Assign internally** if a qualified HQ technician is available, select the technician and choose **Assign**. For outsourced work, choose **Offer to contractor**, select the **Contractor organization**, check **Terms version** and **Offer expires at**, and make sure **Access valid from** and **Access valid until** cover the visit. Then choose **Send offer**. The partner receives the agreed options and picks one when assigning a technician.
4. Reopen the job: the offer waits for the partner, and the assignment waits for the technician to accept. If there is no suitable technician, check qualifications, working hours, conflicts and the job’s date filter. For a submitted internal report, review the report and choose **Accept report** if your role allows it and you did not contribute. The partner reviews outsourced work first. A report returned for rework goes back to the technician, and an accepted report is published to the customer.

![New job form for units, symptoms and preferred times](../assets/en-admin-new-job.png)

*English screen. Step 1 of the HQ new-job form.*

## Decide an installation request

1. Open **Maintenance jobs** → **Installation requests**. Match the customer and request ID in the **Submitted** list. Check quantity, place, model or request details, IoT requirement and preferred times.
2. To decline, choose **Decline**, enter a reason such as “Installation capacity unavailable this month,” then confirm with **Decline**. Use the status filter to find **Declined**. The owner sees the reason in **Installations**.
3. To proceed, choose **Make units and jobs**. Check the planned unit information and fill the required fields in the form. Where units are already linked, choose **Make jobs**. Check the generated IDs under **Jobs** and use the maintenance job workflow to arrange the installation. Asset and job write permissions apply.

## Answer an inquiry and find other HQ tools

1. Open **Billing** → **Inquiries**, choose a **Received** item, and check the linked invoice or restriction.
2. In **Reply (in-app only)**, enter a response such as “The line item covers the August preventive visit.” Choose **Send reply**. Look for **Answered** and the stored reply. The customer can read the reply in the inquiry.
3. To find an invoice, use **Billing** → **Invoices** and set the customer and month. Open the related contract through **Contracts**. A reply leaves the underlying invoice and restriction states as they were.

| Menu | What to look for |
|---|---|
| **Customers & units** | Review the customer, property, room and unit. Changes require asset write access. |
| **Access & roles** | Filter by organization, inspect membership scope, role and end date. Changes require identity write access. |
| **Devices & models** | Check devices, models and firmware information. Device writes require device permissions. |
| **Alerts** | Filter active alerts and check alert policies. Resolving an alert is a separate operation from accepting a job report. |
| **Maintenance jobs** | **Plans** shows recurring work. **Contractors** shows partners and qualifications. **SLA by customer** shows service measures. |
| **Contracts** / **Billing** | Review contract scope, invoices, inquiries and **Contractor payouts**, according to your billing permissions. |
| **Restrictions** / **Automation policies** | Review affected units and policies. Restriction overrides require their own permission. |
| **Energy analysis** / **MRV** / **Offsets** | Review energy and emissions information, MRV work and offset records. |
| **Audit** | Filter audit entries to check the actor, target and outcome. |
