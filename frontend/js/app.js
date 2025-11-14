const { createApp, ref, reactive, onMounted, watch } = Vue;

createApp({
  setup() {
    // ============ STATE ============
    const currentView = ref('dashboard');
    const sidebarCollapsed = ref(false);
    const jobs = ref([]);
    const monitoredJobs = ref([]); // For automatically detected jobs
    const sales = ref([]);
    const expenses = ref([]);
    
    const dashboardStats = reactive({
      jobsToday: 0,
      totalSales: 0,
      totalExpenses: 0,
      netProfit: 0
    });

    // Modal visibility
    const showJobModal = ref(false);
    const showSaleModal = ref(false);
    const showExpenseModal = ref(false);
    const editingJob = ref(null);

    // Forms
    const jobForm = reactive({
      clientName: '',
      jobType: '',
      quantity: '',
      cost: '',
      date: new Date().toISOString().split('T')[0],
      status: 'Pending'
    });

    const saleForm = reactive({
      date: new Date().toISOString().split('T')[0],
      amount: '',
      notes: ''
    });

    const expenseForm = reactive({
      date: new Date().toISOString().split('T')[0],
      category: 'Materials',
      amount: '',
      notes: ''
    });

    // Reports
    const reportStart = ref('');
    const reportEnd = ref('');
    const reportData = ref(null);

    // ADDED: Cost Settings State
    const costSettings = reactive({
      perPage: 0,
      quality: { draft: 0, normal: 0, best: 0 },
      paper: { plain: 0, glossy: 0, cardstock: 0 },
      printType: { grayscale: 0, color: 0 }
    });
    const settingsSaved = ref(false);

    // ============ NEW THEME STATE ============
    // Initialize theme from localStorage or default to 'dark'
    const theme = ref(localStorage.getItem('inkcyt-theme') || 'dark');

    // Watch for theme changes and update <html> and localStorage
    watch(theme, (newTheme) => {
      // Set the data-theme attribute on the <html> element
      document.documentElement.setAttribute('data-theme', newTheme);
      // Save the preference to localStorage
      localStorage.setItem('inkcyt-theme', newTheme);
    }, { immediate: true }); // immediate: true applies theme on initial load

    // Method to toggle theme
    const toggleTheme = () => {
      theme.value = theme.value === 'dark' ? 'light' : 'dark';
    };

    // ============ METHODS ============

    /**
     * Load all data from backend
     */
    const loadData = async () => {
      // Mocking API calls since window.api is not available in browser
      console.log("Loading data...");
      try {
        // Mock data for demonstration
        // const mockJobs = [
        //   { id: 1, clientName: 'Google', jobType: 'Business Cards', quantity: 1000, cost: '150.00', date: '2025-11-08', status: 'Completed' },
        //   { id: 2, clientName: 'Facebook', jobType: 'Flyers', quantity: 500, cost: '80.00', date: '2025-11-09', status: 'In Progress' },
        //   { id: 3, clientName: 'Amazon', jobType: 'Banners', quantity: 10, cost: '300.00', date: '2025-11-10', status: 'Pending' },
        // ];
        // const mockSales = [
        //    { id: 1, date: '2025-11-08', amount: '150.00', notes: 'Google job' },
        // ];
        // const mockExpenses = [
        //   { id: 1, date: '2025-11-01', category: 'Materials', amount: '200.00', notes: 'Paper stock' },
        // ];
        // const mockStats = {
        //   jobsToday: 1,
        //   totalSales: 150.0,
        //   totalExpenses: 200.0,
        //   netProfit: -50.0
        // };

        // In a real Electron app, you'd use:
        jobs.value = await window.api.jobs.getAll();
        sales.value = await window.api.sales.getAll();
        expenses.value = await window.api.expenses.getAll();
        const stats = await window.api.reports.getDashboard();
        monitoredJobs.value = await window.api.monitoredJobs.getAll();
        Object.assign(dashboardStats, stats);
        
        // ADDED: Load cost settings
        const loadedSettings = await window.api.settings.get();
        Object.assign(costSettings, loadedSettings);

        // Using mock data:
        // jobs.value = mockJobs;
        // sales.value = mockSales;
        // expenses.value = mockExpenses;
        // Object.assign(dashboardStats, mockStats);

      } catch (error) {
        console.error('Error loading data:', error);
        alert('Failed to load data. Please check console.'); // Kept alert for now, as in original
      }
    };

    /**
     * Save or update a print job
     */
    const saveJob = async () => {
      try {
        const jobData = { ...jobForm };
        
        if (editingJob.value) {
          console.log("Updating job:", editingJob.value.id, jobData);
          await window.api.jobs.update(editingJob.value.id, jobData);
        } else {
          console.log("Adding job:", jobData);
          await window.api.jobs.add(jobData);
        }
        showJobModal.value = false;
        resetJobForm();
        await loadData(); // Reload data
      } catch (error) {
        console.error('Error saving job:', error);
        alert('Failed to save job. Please try again.');
      }
    };

    /**
     * Edit an existing job
     */
    const editJob = (job) => {
      editingJob.value = job;
      Object.assign(jobForm, job);
      showJobModal.value = true;
    };

    /**
     * Delete a print job
     */
    const deleteJob = async (id) => {
      if (confirm('Delete this job?')) {
        try {
          console.log("Deleting job:", id);
          await window.api.jobs.delete(id);
          await loadData();
        } catch (error)
 {
          console.error('Error deleting job:', error);
          alert('Failed to delete job. Please try again.');
        }
      }
    };

    /**
     * Save a new sale
     */
    const saveSale = async () => {
      try {
        const saleData = { ...saleForm };
        console.log("Adding sale:", saleData);
        await window.api.sales.add(saleData);
        showSaleModal.value = false;
        resetSaleForm();
        await loadData();
      } catch (error) {
        console.error('Error saving sale:', error);
        alert('Failed to save sale. Please try again.');
      }
    };

    /**
     * Delete a sale record
     */
    const deleteSale = async (id) => {
      if (confirm('Delete this sale?')) {
        try {
          console.log("Deleting sale:", id);
          // await window.api.sales.delete(id);
          await loadData();
        } catch (error) {
          console.error('Error deleting sale:', error);
          alert('Failed to delete sale. Please try again.');
        }
      }
    };

    /**
     * Save a new expense
     */
    const saveExpense = async () => {
      try {
        const expenseData = { ...expenseForm };
        console.log("Adding expense:", expenseData);
        await window.api.expenses.add(expenseData);
        showExpenseModal.value = false;
        resetExpenseForm();
        await loadData();
      } catch (error) {
        console.error('Error saving expense:', error);
        alert('Failed to save expense. Please try again.');
      }
    };

    /**
     * Delete an expense record
     */
    const deleteExpense = async (id) => {
      if (confirm('Delete this expense?')) {
        try {
          console.log("Deleting expense:", id);
          await window.api.expenses.delete(id);
          await loadData();
        } catch (error) {
          console.error('Error deleting expense:', error);
          alert('Failed to delete expense. Please try again.');
        }
      }
    };

    /**
     * Generate a report for a specific period
     */
    const generateReport = async () => {
      if (reportStart.value && reportEnd.value) {
        try {
          console.log("Generating report for:", reportStart.value, "to", reportEnd.value);
          const report = await window.api.reports.getByPeriod(
            reportStart.value, 
            reportEnd.value
          );
          
          // Mock report data
        //   const report = {
        //     totalJobs: 5,
        //     totalSales: 750.0,
        //     totalExpenses: 300.0,
        //     netProfit: 450.0
        //   };
          reportData.value = report;

        } catch (error) {
          console.error('Error generating report:', error);
          alert('Failed to generate report. Please try again.');
        }
      } else {
        alert('Please select both start and end dates.');
      }
    };

    // ADDED: Save Settings Method
    /**
     * Save the cost settings to the JSON file
     */
    const saveSettings = async () => {
      try {
        await window.api.settings.save(JSON.parse(JSON.stringify(costSettings)));
        settingsSaved.value = true;
        // Reset button state after 3 seconds
        setTimeout(() => {
          settingsSaved.value = false;
        }, 3000);
      } catch (error) {
        console.error('Error saving settings:', error);
        alert('Failed to save settings. Please try again.');
      }
    };

    /**
     * Reset job form to initial state
     */
    const resetJobForm = () => {
      Object.assign(jobForm, {
        clientName: '',
        jobType: '',
        quantity: '',
        cost: '',
        date: new Date().toISOString().split('T')[0],
        status: 'Pending'
      });
      editingJob.value = null;
    };

    /**
     * Reset sale form to initial state
     */
    const resetSaleForm = () => {
      Object.assign(saleForm, {
        date: new Date().toISOString().split('T')[0],
        amount: '',
        notes: ''
      });
    };

    /**
     * Reset expense form to initial state
     */
    const resetExpenseForm = () => {
      Object.assign(expenseForm, {
        date: new Date().toISOString().split('T')[0],
        category: 'Materials',
        amount: '',
        notes: ''
      });
    };

    /**
     * Get Tailwind color classes for job status
     */
    const getStatusColor = (status) => {
      const colors = {
        'Pending': 'bg-warning/20 text-warning',      // Was bg-yellow-100 text-yellow-800
        'In Progress': 'bg-primary/20 text-primary',    // Was bg-blue-100 text-blue-800
        'Completed': 'bg-success/20 text-success',    // Was bg-green-100 text-green-800
        'Cancelled': 'bg-error/20 text-error'        // Was bg-red-100 text-red-800
      };
      return colors[status] || 'bg-base-200 text-base-content'; // Was bg-gray-100 text-gray-800
    };

    // ============ LIFECYCLE ============
    onMounted(async () => {
      await loadData();
      // Theme is applied via watch(immediate: true)

      // Start listening for monitored print jobs
      if (window.api && window.api.monitoring) {
        removeJobListener = window.api.monitoring.onPrintJobUpdate((job) => {
          console.log('Received print job update:', job);
          
          // Find if job already exists in the list
          const index = monitoredJobs.value.findIndex(j => j.id === job.id);
          if (index !== -1) {
            // Update existing job
            monitoredJobs.value[index] = job;
          } else {
            // Add new job to the top of the list
            monitoredJobs.value.unshift(job);
          }
        });
      }
    });
    // onMounted(() => {
    //   loadData();
    //   // Theme is applied via watch(immediate: true)
    // });

    // ============ RETURN ============
    return {
      // State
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
      monitoredJobs, // <-- Add this
      
      // ADDED: Settings state
      costSettings,
      settingsSaved,

      // Theme
      theme,
      toggleTheme,

      // Methods
      loadData,
      saveJob,
      editJob,
      deleteJob,
      saveSale,
      deleteSale,
      saveExpense,
      deleteExpense,
      generateReport,
      resetJobForm,
      resetSaleForm,
      resetExpenseForm,
      getStatusColor,

      // ADDED: Settings method
      saveSettings
    };
  }
}).mount('#app');