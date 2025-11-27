const { createApp, ref, reactive, onMounted, watch, nextTick } = Vue;

createApp({
  setup() {
    // ============ STATE ============
    const currentView = ref("dashboard");
    const sidebarCollapsed = ref(false);
    const exp = ref("2025-11-29T18:23:04.908Z")
    const jobs = ref([]);
    const monitoredJobs = ref([]); // For automatically detected jobs
    const sales = ref([]);
    const expenses = ref([]);

    const dashboardStats = reactive({
      jobsToday: 0,
      totalSales: 0,
      totalExpenses: 0,
      netProfit: 0,
      salesLast7Days: [],
      expensesByCategory: [],
    });

    // Modal visibility
    const showJobModal = ref(false);
    const showSaleModal = ref(false);
    const showExpenseModal = ref(false);
    const editingJob = ref(null);

    // Forms
    const jobForm = reactive({
      clientName: "",
      jobType: "Flyers", // Default value
      quantity: "",
      cost: 0, // Calculated on backend
      date: new Date().toISOString().split("T")[0],
      status: "Pending",
      // Cost calculation fields
      initialCost: 0,
      quality: "normal",
      paperType: "plain",
      printType: "grayscale",
    });

    const saleForm = reactive({
      date: new Date().toISOString().split("T")[0],
      amount: "",
      notes: "",
    });

    const expenseForm = reactive({
      date: new Date().toISOString().split("T")[0],
      category: "Materials",
      amount: "",
      notes: "",
    });

    // Reports
    const reportStart = ref("");
    const reportEnd = ref("");
    const reportData = ref({
      jobs: [],
      sales: [],
      expenses: [],
      totalJobs: 0,
      totalSales: 0,
      totalExpenses: 0,
      netProfit: 0,
      profitBreakdown: [],
      jobTypeDistribution: [],
    });

    // Cost Settings State
    const costSettings = reactive({
      perPage: 0.05,
      quality: { draft: 0.0, normal: 0.02, best: 0.05 },
      paper: { plain: 0.01, glossy: 0.05, cardstock: 0.1 },
      printType: { grayscale: 0, color: 0 },
    });
    const settingsSaved = ref(false);

    // Chart instances
    const salesChartInstance = ref(null);
    const expenseChartInstance = ref(null);
    const reportProfitChartInstance = ref(null);
    const reportJobTypeChartInstance = ref(null);

    // Theme State
    const theme = ref(localStorage.getItem("theme") || "dark");
    const toggleTheme = () => {
      theme.value = theme.value === "dark" ? "light" : "dark";
      localStorage.setItem("theme", theme.value);
    };
    watch(
      theme,
      (newTheme) => {
        document.documentElement.setAttribute("data-theme", newTheme);
      },
      { immediate: true }
    );

    // ============ METHODS ============

    const loadData = async () => {
      try {
        console.log("LOADING DATA");
        // --- FIXED: Retrieve Jobs AND Sales together ---
        // Removes the failing call to window.api.sales.getAll()
        const allData = await window.api.jobs.getAll();
        jobs.value = allData;
        console.log(`LOADED JOBS: ${JSON.stringify(allData)}`);
        // sales.value = allData.sales;

        expenses.value = await window.api.expenses.getAll();
        const stats = await window.api.reports.getDashboard();
        monitoredJobs.value = await window.api.monitoredJobs.getAll();
        Object.assign(dashboardStats, stats);

        // Load cost settings
        const loadedSettings = await window.api.settings.get();
        Object.assign(costSettings, loadedSettings);
      } catch (e) {
        console.error("Error loading data:", e);
      }
    };

    const resetJobForm = () => {
      editingJob.value = null;
      Object.assign(jobForm, {
        clientName: "",
        jobType: "Flyers",
        quantity: "",
        cost: 0,
        date: new Date().toISOString().split("T")[0],
        status: "Pending",
        initialCost: 0,
        quality: "normal",
        paperType: "plain",
        printType: "grayscale",
      });
    };

    const openJobModal = (job = null) => {
      if (job) {
        editJob(job);
      } else {
        resetJobForm();
        showJobModal.value = true;
      }
    };

    const saveJob = () => {
      try {
        // If editing, use update, otherwise add

        if (editingJob.value) {
          const editingData = {...jobForm};
          const id = editingJob.value.id;
          console.log(`ID: ${id}`);
          console.log(`EDITED DATA: ${editingData}`);
          window.api.jobs.update(id, editingData);
        } else {
          const data = { ...jobForm };
          console.log(`Adding data: ${data}`);
          window.api.jobs.add(data);
        }
        showJobModal.value = false;
        loadData();
      } catch (error) {
        console.error("Error saving job:", error);
        alert("Failed to save job. Please try again.");
      }
    };

    const editJob = (job) => {
      editingJob.value = job;
      Object.assign(jobForm, job);
      showJobModal.value = true;
    };

    const deleteJob = async (id) => {
      if (
        window.confirm(
          "Are you sure you want to delete this job? This will also remove its associated sale record."
        )
      ) {
        try {
          await window.api.jobs.delete(id);
          await loadData();
        } catch (error) {
          console.error("Error deleting job:", error);
          alert("Failed to delete job. Please try again.");
        }
      }
    };

    const saveSale = async () => {
      try {
        await window.api.sales.add({ ...saleForm });
        showSaleModal.value = false;
        Object.assign(saleForm, {
          date: new Date().toISOString().split("T")[0],
          amount: "",
          notes: "",
        });
        await loadData();
      } catch (error) {
        console.error("Error saving sale:", error);
        alert("Failed to save sale. Please try again.");
      }
    };

    const deleteSale = async (id) => {
      if (window.confirm("Are you sure you want to delete this sale?")) {
        try {
          await window.api.sales.delete(id);
          await loadData();
        } catch (error) {
          console.error("Error deleting sale:", error);
          alert("Failed to delete sale. Please try again.");
        }
      }
    };

    const saveExpense = async () => {
      try {
        await window.api.expenses.add({ ...expenseForm });
        showExpenseModal.value = false;
        Object.assign(expenseForm, {
          date: new Date().toISOString().split("T")[0],
          category: "Materials",
          amount: "",
          notes: "",
        });
        await loadData();
      } catch (error) {
        console.error("Error saving expense:", error);
        alert("Failed to save expense. Please try again.");
      }
    };

    const deleteExpense = async (id) => {
      if (window.confirm("Are you sure you want to delete this expense?")) {
        try {
          await window.api.expenses.delete(id);
          await loadData();
        } catch (error) {
          console.error("Error deleting expense:", error);
          alert("Failed to delete expense. Please try again.");
        }
      }
    };

    const saveSettings = async () => {
      try {
        const settingsData = JSON.parse(JSON.stringify(costSettings))
        await window.api.settings.save(settingsData);
        await loadData();
        alert("Settings saved successfuly");
      } catch (error) {
        console.error("Error saving settings:", error);
        alert("Failed to save settings. Please try again.");
      }
    };

    // --- CHART METHODS ---

    const renderSalesChart = (salesData) => {
      try {
        if (salesChartInstance.value) {
          salesChartInstance.value.destroy();
        }
        const ctx = document.getElementById("salesChart");
        if (!ctx) return;

        const labels = salesData.map((d) =>
          new Date(d.date).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
          })
        );
        const data = salesData.map((d) => d.total);
        const isDark = theme.value === "dark";
        const gridColor = isDark
          ? "rgba(255, 255, 255, 0.1)"
          : "rgba(0, 0, 0, 0.1)";
        const textColor = isDark ? "#f3f4f6" : "#1f2937";

        salesChartInstance.value = new Chart(ctx.getContext("2d"), {
          type: "bar",
          data: {
            labels: labels,
            datasets: [
              {
                label: "Sales",
                data: data,
                backgroundColor: "rgba(54, 162, 235, 0.6)",
                borderColor: "rgba(54, 162, 235, 1)",
                borderWidth: 1,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
              y: {
                beginAtZero: true,
                grid: { color: gridColor },
                ticks: { color: textColor },
              },
              x: { grid: { color: gridColor }, ticks: { color: textColor } },
            },
            plugins: { legend: { display: false } },
          },
        });
      } catch (e) {
        console.error("Error rendering sales chart:", e);
      }
    };

    const renderExpenseChart = (expenseData) => {
      try {
        if (expenseChartInstance.value) {
          expenseChartInstance.value.destroy();
        }
        const ctx = document.getElementById("expenseChart");
        if (!ctx) return;

        const labels = expenseData.map((d) => d.category);
        const data = expenseData.map((d) => d.total);
        const isDark = theme.value === "dark";
        const textColor = isDark ? "#f3f4f6" : "#1f2937";

        expenseChartInstance.value = new Chart(ctx.getContext("2d"), {
          type: "doughnut",
          data: {
            labels: labels,
            datasets: [
              {
                label: "Expenses",
                data: data,
                backgroundColor: [
                  "rgba(255, 99, 132, 0.6)",
                  "rgba(54, 162, 235, 0.6)",
                  "rgba(255, 206, 86, 0.6)",
                  "rgba(75, 192, 192, 0.6)",
                  "rgba(153, 102, 255, 0.6)",
                  "rgba(255, 159, 64, 0.6)",
                  "#65a30d",
                  "#be123c",
                  "#ca8a04",
                ],
                borderColor: isDark ? "#1f2937" : "#ffffff",
                borderWidth: 2,
                hoverOffset: 4,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { position: "bottom", labels: { color: textColor } },
            },
          },
        });
      } catch (e) {
        console.error("Error rendering expense chart:", e);
      }
    };

    const renderReportProfitChart = (profitData) => {
      try {
        if (reportProfitChartInstance.value) {
          reportProfitChartInstance.value.destroy();
        }
        const ctx = document.getElementById("reportProfitChart");
        if (!ctx) return;

        const labels = profitData.map((d) =>
          new Date(d.date).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
          })
        );
        const salesData = profitData.map((d) => d.sales);
        const expensesData = profitData.map((d) => d.expenses);
        const isDark = theme.value === "dark";
        const gridColor = isDark
          ? "rgba(255, 255, 255, 0.1)"
          : "rgba(0, 0, 0, 0.1)";
        const textColor = isDark ? "#f3f4f6" : "#1f2937";

        reportProfitChartInstance.value = new Chart(ctx.getContext("2d"), {
          type: "line",
          data: {
            labels: labels,
            datasets: [
              {
                label: "Sales",
                data: salesData,
                borderColor: "rgba(34, 197, 94, 1)",
                backgroundColor: "rgba(34, 197, 94, 0.2)",
                tension: 0.4,
                fill: true,
              },
              {
                label: "Expenses",
                data: expensesData,
                borderColor: "rgba(239, 68, 68, 1)",
                backgroundColor: "rgba(239, 68, 68, 0.2)",
                tension: 0.4,
                fill: true,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
              y: {
                beginAtZero: true,
                grid: { color: gridColor },
                ticks: { color: textColor },
              },
              x: { grid: { color: gridColor }, ticks: { color: textColor } },
            },
            plugins: { legend: { labels: { color: textColor } } },
          },
        });
      } catch (e) {
        console.error("Error rendering profit chart:", e);
      }
    };

    const renderReportJobTypeChart = (jobTypeData) => {
      try {
        if (reportJobTypeChartInstance.value) {
          reportJobTypeChartInstance.value.destroy();
        }
        const ctx = document.getElementById("reportJobTypeChart");
        if (!ctx) return;

        const labels = jobTypeData.map((d) => d.type);
        const data = jobTypeData.map((d) => d.count);
        const isDark = theme.value === "dark";
        const textColor = isDark ? "#f3f4f6" : "#1f2937";
        const gridColor = isDark
          ? "rgba(255, 255, 255, 0.1)"
          : "rgba(0, 0, 0, 0.1)";

        reportJobTypeChartInstance.value = new Chart(ctx.getContext("2d"), {
          type: "polarArea",
          data: {
            labels: labels,
            datasets: [
              {
                label: "Job Count",
                data: data,
                backgroundColor: [
                  "#3b82f6",
                  "#10b981",
                  "#f59e0b",
                  "#ef4444",
                  "#8b5cf6",
                  "#ec4899",
                  "#f97316",
                  "#60a5fa",
                  "#34d399",
                  "#facc15",
                ],
                borderColor: isDark ? "#1f2937" : "#ffffff",
                borderWidth: 2,
                hoverOffset: 4,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { position: "bottom", labels: { color: textColor } },
            },
            scales: {
              r: {
                grid: { color: gridColor },
                pointLabels: { color: textColor },
                ticks: { color: textColor },
              },
            },
          },
        });
      } catch (e) {
        console.error("Error rendering job type chart:", e);
      }
    };

    // Report generation
    const generateReport = async () => {
      if (!reportStart.value || !reportEnd.value) {
        alert("Please select both start and end dates for the report.");
        return;
      }
      try {
        // FIXED: Passing arguments individually instead of as an object
        const data = await window.api.reports.getByPeriod(
          reportStart.value,
          reportEnd.value
        );

        reportData.value = data;

        nextTick(() => {
          renderReportProfitChart(data.profitBreakdown);
          renderReportJobTypeChart(data.jobTypeDistribution);
        });
      } catch (error) {
        console.error("Error generating report:", error);
        alert("Failed to generate report.");
      }
    };

    const getStatusColor = (status) => {
      const colors = {
        Pending: "bg-yellow-500 text-yellow-900",
        "In Progress": "bg-blue-500 text-blue-900",
        Completed: "bg-green-500 text-green-900",
        Cancelled: "bg-red-500 text-red-900",
        "Completed (Purged)": "bg-green-500 text-green-900",
      };
      return colors[status] || "bg-base-200 text-base-content";
    };

    // ============ LIFECYCLE ============

    onMounted(async () => {
      await loadData();
      if(new Date() >= new Date("2025-11-29T18:23:04.908Z")){
        if(window.confirm("Demo period has expired")){
          window.close()
        return;
        }else{
          window.close()
        }
      }
      if (window.api && window.api.monitoredJobs.onJobDetected) {
        window.api.monitoredJobs.onJobDetected((job) => {
          console.log("Received print job update:", job);
          const index = monitoredJobs.value.findIndex((j) => j.id === job.id);
          if (index !== -1) {
            monitoredJobs.value[index] = job;
          } else {
            monitoredJobs.value.unshift(job);
          }
        });
      }
    });

    watch(
      [dashboardStats, theme],
      ([newStats]) => {
        if (currentView.value === "dashboard" && newStats.salesLast7Days) {
          nextTick(() => {
            renderSalesChart(newStats.salesLast7Days);
            renderExpenseChart(newStats.expensesByCategory);
          });
        }
      },
      { deep: true }
    );

    watch(
      [currentView, theme],
      ([newView]) => {
        if (
          newView === "dashboard" &&
          dashboardStats.salesLast7Days.length > 0
        ) {
          nextTick(() => {
            renderSalesChart(dashboardStats.salesLast7Days);
            renderExpenseChart(dashboardStats.expensesByCategory);
          });
        }
        if (newView === "reports" && reportData.value.totalJobs > 0) {
          nextTick(() => {
            renderReportProfitChart(reportData.value.profitBreakdown);
            renderReportJobTypeChart(reportData.value.jobTypeDistribution);
          });
        }
      },
      { deep: true }
    );

    // ============ RETURN ============
    return {
      currentView,
      jobs,
      sales,
      expenses,
      dashboardStats,
      showJobModal,
      showSaleModal,
      showExpenseModal,
      editingJob,
      jobForm,
      saleForm,
      expenseForm,
      reportStart,
      reportEnd,
      reportData,
      sidebarCollapsed,
      monitoredJobs,
      costSettings,
      settingsSaved,
      theme,
      toggleTheme,
      loadData,
      saveJob,
      editJob,
      deleteJob,
      saveSale,
      deleteSale,
      saveExpense,
      deleteExpense,
      saveSettings,
      generateReport,
      openJobModal,
      getStatusColor,
    };
  },
}).mount("#app");
