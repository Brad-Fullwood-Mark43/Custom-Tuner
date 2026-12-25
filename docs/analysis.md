# Cummins field guide · 2003 Ram 3500, 5.9 L common rail

## Establish the baseline
Confirm engine rating, ECM operating system, transmission, converter or clutch, turbo, injector and pump history. Treat file labels as hypotheses. A filename, checksum, percent table change, and measured horsepower are four different observations. Keep original reads, HPL and CSV exports paired. No sample workbook proves an OEM value.

## Match before interpreting
Use the same calibrated sensors, units, payload, gear and lockup, grade, temperatures and pedal range. Compare repeated controlled dyno runs. Exclude shifts and invalid samples. A pedal floor alone cannot match load. The automatic grouping uses 100 RPM and 10 percentage-point pedal bins. Review paired counts. Samples in one pull are correlated. Do not infer statistical confidence from a high row count.

## Fuel supply
Compare actual and desired high-pressure rail signals in the same units, including the absolute tracking error and signed deficit. Transients can cause lag. Repeated shortfall at comparable steady load warrants checking codes, fuel filter condition, low-side supply and sensor validity with a qualified diesel technician before adding power. Rail pressure cannot establish lift-pump pressure. Never open a running high-pressure system.

## Air and exhaust
Keep boost separate from manifold absolute pressure. Gauge boost = MAP minus simultaneous ambient absolute pressure, with matching units. Use time-aligned pre-turbine drive pressure and boost with the same reference. Avoid ratios near zero boost. Neither EGT nor a fueling channel measures opacity. Investigate visible soot as a combustion or airflow symptom. Maintain emissions controls and engine protection.

## Thermal review and towing
Record EGT probe position, units, sensor calibration and sustained exposure. A pre-turbine limit cannot be transferred to a post-turbine reading. Transmission pan and converter outlet temperatures differ. Use documented limits for the specific hardware and duty cycle. No reading or missing limits means unknown. Power estimates never certify towing capacity or safety.

## Timing and power
Geometric crank span in degrees = RPM × pulse width in microseconds × 0.000006. Command duration need not equal actual fuel delivery. Do not infer mass or combustion phasing from duration alone. For measured shaft torque in lb-ft at the same shaft RPM, mechanical hp = torque × RPM / 5252.11. ECM torque is a model, not dyno evidence. Wheel torque needs wheel RPM. A change in kinetic energy divided by elapsed time is average net acceleration power only. It excludes grade, drag, rolling losses and rotating inertia. Never mix crank and wheel power.

## Sources and scope
- HP Tuners Cummins controller support https://www.hptuners.com/articles/hp-tuners-completes-significant-update-to-cummins-support/
- HP Tuners comparison limitations https://support.hptuners.com/support/solutions/articles/153000105873-comparing-two-tune-files
- HP Tuners analog input setup https://docs.hptuners.com/Knowledge_Base_Articles/How_to_Install_Your_ProLink_to_Your_MPVI_Device/
- Oregon Fuel Injection, 2003–07 diagnostics https://cdn.oregonfuelinjection.com/content/uploads/2016/08/dodge-5.9-03-07-diagnostic.pdf
- DieselNet emission formation https://dieselnet.com/tech/diesel_emiform.php
- Spreadsheet reference only https://github.com/akudlacek/cummins_tuning_calc
