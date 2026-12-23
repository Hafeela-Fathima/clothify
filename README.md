# Clothify – Clothing Shop Billing & Inventory Management System

Clothify is a web-based billing and inventory management application designed for clothing shops. It helps shop owners manage products, track stock, create customer bills, handle returns and exchanges, and monitor sales through a centralized dashboard.

## ✨ Features

### 📊 Dashboard
- Overview of daily sales and total sales.
- Track returns and product counts.
- Low-stock alerts and restock information.
- Role-based dashboard information.

### 📦 Product Management
- Add and manage clothing products.
- Support for different sizes and colours.
- Automatic product codes and variant SKUs.
- Manage product descriptions and pricing.
- Activate or deactivate products.

### 📋 Inventory Management
- Track stock quantities.
- Record stock movements.
- Adjust stock and update stock counts.
- Monitor low-stock products.

### 🧾 Billing & Sales
- Create and manage customer bills.
- Support multiple payment methods.
- Handle partial payments and unpaid balances.
- Apply discounts.
- Generate invoices using saved transaction details.

### 🔄 Returns & Exchanges
- Process cash refunds.
- Support product exchanges.
- Calculate additional payments or refunds.
- Manage store credit.
- Track return and exchange records.

### 📈 Reports
- View sales reports.
- Monitor product performance.
- Identify best-selling products.

### 👥 User Roles
- Owner and cashier roles.
- Role-based access to application features.
- Owner-managed cashier accounts.

### ⚙️ Settings
- GST configuration.
- Shop and billing settings.
- Cashier discount limits.

## 🛠️ Technology Stack

- **Frontend:** React, JavaScript, Vite
- **Backend & Database:** Supabase
- **Authentication:** Supabase Auth
- **Database Security:** PostgreSQL Row Level Security (RLS)
- **Testing:** Playwright
- **Version Control:** Git and GitHub
- **Deployment:** Vercel

## 🚀 Live Application

[Visit Clothify](https://clothify-hn1q.vercel.app)

## 💻 Run Locally

1. Clone the repository:

   ```bash
   git clone https://github.com/Hafeela-Fathima/clothify.git
   ```

2. Navigate to the project folder:

   ```bash
   cd clothify
   ```

3. Install dependencies:

   ```bash
   npm install
   ```

4. Create a `.env` file in the project root and configure your Supabase credentials:

   ```env
   VITE_SUPABASE_URL=your_supabase_project_url
   VITE_SUPABASE_publishable_KEY=your_supabase_publishable_key
   ```

5. Start the development server:

   ```bash
   npm run dev
   ```

6. Build the application:

   ```bash
   npm run build
   ```

## 🔐 Security

- Supabase authentication.
- Role-based access control.
- Database Row Level Security policies.
- Secure server-side handling of privileged operations.

**Important:** Never commit `.env` files, passwords, API secrets, or service-role keys to GitHub.

## 📌 Project Information

- **Project Name:** Clothify
- **Project Type:** Clothing Shop Billing & Inventory Management System
- **Version:** 1.0.0
- **Deployment:** Vercel

## 📸 Application Screenshots

### Dashboard
![Dashboard](screenshots/dashboard.png)

### Product Management
![Products](screenshots/products.png)

### Billing
![Billing](screenshots/billing.png)

### Returns & Exchanges
![Returns](screenshots/returns.png)

### Reports
![Reports](screenshots/reports.png)

---

Developed as a practical software project to simplify clothing shop billing and inventory management.
